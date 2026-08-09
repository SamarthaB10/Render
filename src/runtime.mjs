import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, renameSync, statSync, unlinkSync, watch, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkWorkspace,
  markWorkspaceStopped,
  promoteSnapshot,
  recordFailure,
  restoreSnapshot,
  statusWorkspace
} from "./workspace.mjs";
import { persistLifecycleState } from "./lifecycle.mjs";
import { updateManifest, validateManifest } from "./manifest.mjs";
import { readPreferences, writePreferences } from "./preferences.mjs";
import { compileWidgetCandidate } from "./widget-candidate.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Receipt: perf/receipts/phase8-worker.json
const SUPERVISOR_STARTUP_TIMEOUT_MS = 5000;
export function buildRuntimeTree(source, filename = "widget.tsx", options = {}) {
  return compileWidgetCandidate({
    source,
    filename,
    state: options.state,
    mode: options.mode,
    size: options.size
  }).tree;
}

export function prepareRun(workspace, requestId = randomUUID()) {
  const check = checkWorkspace(workspace, requestId);
  if (!check.ok) return { ...check, operation: "run" };

  const root = path.resolve(workspace);
  const { manifest, tree } = check.candidate;

  const runtimePath = path.join(root, ".render/runtime/tree.json");
  const manifestPath = path.join(root, ".render/runtime/manifest.json");
  if (!existsSync(path.dirname(runtimePath))) {
    return {
      requestId,
      operation: "run",
      workspace: root,
      ok: false,
      diagnostics: [{
        code: "missing-runtime-directory",
        path: ".render/runtime",
        message: "run render init before running a widget"
      }]
    };
  }
  const candidatePath = `${runtimePath}.${randomUUID()}.tmp`;
  writeFileSync(candidatePath, `${JSON.stringify(tree, null, 2)}\n`, "utf8");
  renameSync(candidatePath, runtimePath);
  const manifestCandidatePath = `${manifestPath}.${randomUUID()}.tmp`;
  writeFileSync(manifestCandidatePath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  renameSync(manifestCandidatePath, manifestPath);

  return {
    requestId,
    operation: "run",
    workspace: root,
    ok: true,
    runtimeTreePath: runtimePath,
    runtimeManifestPath: manifestPath,
    diagnostics: []
  };
}

export function runWorkspace(workspace, requestId = randomUUID(), options = {}) {
  const root = path.resolve(workspace);
  const hostPath = options.hostPath === undefined ? findHostPath() : options.hostPath;
  if (isNativeHost(hostPath) && options.supervised !== false) {
    return runSupervisedWorkspace(root, requestId, hostPath);
  }

  const prepared = prepareRun(workspace, requestId);
  if (!prepared.ok) {
    recordFailure(workspace, prepared.diagnostics, requestId);
    return prepared;
  }

  if (!hostPath || !existsSync(hostPath)) {
    const result = {
      ...prepared,
      ok: false,
      diagnostics: [{
        code: "host-not-built",
        path: ".build/debug/RenderHost.app/Contents/MacOS/RenderHost",
        message: "run npm run package:host before running a native widget"
      }]
    };
    recordFailure(root, result.diagnostics, requestId);
    return result;
  }

  const promotion = promoteSnapshot(root, requestId);
  stopPreviousHost(root);
  const hostLogPath = createHostLogPath(root);
  const logHandle = openSync(hostLogPath, "a");
  let child;
  try {
    child = spawn(hostPath, ["--workspace", root], {
      detached: true,
      stdio: ["ignore", logHandle, logHandle],
      env: { ...process.env, RENDER_WORKSPACE: root }
    });
  } finally {
    closeSync(logHandle);
  }
  child.unref();
  const state = {
    ...promotion.state,
    status: "running",
    running: true,
    stopRequested: false,
    processId: child.pid,
    workerProcessId: null,
    hostLogPath,
    lastTransitionAt: new Date().toISOString()
  };
  updateState(root, { ...state, lifecycleState: "running" }, {
    requestId,
    event: "host.started",
    reason: "native host started with a validated snapshot",
    to: "running"
  });
  return {
    ...prepared,
    running: true,
    processId: child.pid,
    hostLogPath,
    activeVersion: promotion.version,
    lastKnownGoodVersion: promotion.version
  };
}

function runSupervisedWorkspace(root, requestId, hostPath) {
  const check = checkWorkspace(root, requestId);
  if (!check.ok) {
    recordFailure(root, check.diagnostics, requestId);
    return { ...check, operation: "run" };
  }

  const { manifest } = check.candidate;
  const runtimeRoot = path.join(root, ".render/runtime");
  if (!existsSync(runtimeRoot)) {
    const result = {
      requestId,
      operation: "run",
      workspace: root,
      ok: false,
      diagnostics: [{
        code: "missing-runtime-directory",
        path: ".render/runtime",
        message: "run render init before running a widget"
      }]
    };
    recordFailure(root, result.diagnostics, requestId);
    return result;
  }

  writeAtomically(
    path.join(runtimeRoot, "manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`
  );
  const launched = launchNativeSupervisor(root, hostPath);
  if (!launched.ok) {
    recordFailure(root, launched.diagnostics, requestId);
    return {
      requestId,
      operation: "run",
      workspace: root,
      ok: false,
      diagnostics: launched.diagnostics
    };
  }

  stopPreviousHost(root);
  const promotion = promoteSnapshot(root, requestId);
  const state = {
    ...promotion.state,
    status: "running",
    running: true,
    stopRequested: false,
    processId: launched.processId,
    workerProcessId: launched.worker?.processId ?? null,
    workerStatePath: launched.workerStatePath,
    hostLogPath: launched.hostLogPath,
    lastTransitionAt: new Date().toISOString()
  };
  updateState(root, { ...state, lifecycleState: "running" }, {
    requestId,
    event: "host.started",
    reason: "native supervisor started with a validated snapshot",
    to: "running"
  });
  return {
    requestId,
    operation: "run",
    workspace: root,
    ok: true,
    running: true,
    processId: launched.processId,
    workerProcessId: launched.worker?.processId ?? null,
    activeVersion: promotion.version,
    lastKnownGoodVersion: promotion.version,
    worker: launched.worker,
    workerStatePath: launched.workerStatePath,
    hostLogPath: launched.hostLogPath
  };
}

function launchNativeSupervisor(root, hostPath) {
  const supervisorID = randomUUID();
  const workerSourcePath = path.join(root, `.render/runtime/source-${supervisorID}.tsx`);
  const workerStatePath = path.join(root, `.render/runtime/worker-state-${supervisorID}.json`);
  const workerTreePath = path.join(root, `.render/runtime/tree-${supervisorID}.json`);
  writeAtomically(workerSourcePath, readFileSync(path.join(root, "widget.tsx")));
  try {
    unlinkSync(workerStatePath);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  const workerScript = process.env.RENDER_WORKER_SCRIPT ?? path.join(repositoryRoot, "src/worker.mjs");
  const hostLogPath = path.join(root, ".render", "logs", `host-${supervisorID}.log`);
  const logHandle = openSync(hostLogPath, "a");
  let child;
  try {
    child = spawn(hostPath, [
      "--workspace", root,
      "--worker-script", workerScript,
      "--worker-source-path", workerSourcePath,
      "--worker-state-path", workerStatePath,
      "--worker-tree-path", workerTreePath
    ], {
      detached: true,
      stdio: ["ignore", logHandle, logHandle],
      env: { ...process.env, RENDER_WORKER_SCRIPT: workerScript }
    });
  } finally {
    closeSync(logHandle);
  }
  child.unref();

  const worker = waitForWorkerState(workerStatePath, SUPERVISOR_STARTUP_TIMEOUT_MS);
  if (!worker || worker.status !== "ready") {
    try {
      process.kill(child.pid);
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
    return {
      ok: false,
      diagnostics: worker?.diagnostics ?? [{
        code: "worker-start-timeout",
        path: workerStatePath,
        message: `native supervisor did not report a ready worker within ${SUPERVISOR_STARTUP_TIMEOUT_MS}ms`
      }]
    };
  }
  if (!existsSync(workerTreePath)) {
    try {
      process.kill(child.pid);
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
    return {
      ok: false,
      diagnostics: [{
        code: "worker-tree-missing",
        path: workerTreePath,
        message: "native supervisor reported ready without publishing a runtime tree"
      }]
    };
  }
  writeAtomically(
    path.join(root, ".render/runtime/tree.json"),
    readFileSync(workerTreePath)
  );
  return { ok: true, processId: child.pid, worker, workerSourcePath, workerStatePath, workerTreePath, hostLogPath };
}

function waitForWorkerState(workerStatePath, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (existsSync(workerStatePath)) {
      try {
        return JSON.parse(readFileSync(workerStatePath, "utf8"));
      } catch {
        // The native supervisor writes the state atomically; try again if a partial file is observed.
      }
    }
    sleepSynchronously(25);
  }
  return null;
}

function sleepSynchronously(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

export function moveWorkspace(
  workspace,
  { corner, offsetX, offsetY } = {},
  requestId = randomUUID(),
  options = {}
) {
  const root = path.resolve(workspace);
  const check = checkWorkspace(root, requestId);
  if (!check.ok) return { ...check, operation: "move" };

  const sourcePath = path.join(root, "widget.tsx");
  const runtimeManifestPath = path.join(root, ".render/runtime/manifest.json");
  const sourceBefore = readFileSync(sourcePath, "utf8");
  const runtimeManifestBefore = existsSync(runtimeManifestPath)
    ? readFileSync(runtimeManifestPath, "utf8")
    : null;
  const current = check.candidate.manifest;
  const nextAnchor = {
    corner: corner ?? current.anchor.corner,
    offset: {
      x: offsetX ?? current.anchor.offset.x,
      y: offsetY ?? current.anchor.offset.y
    }
  };
  const issues = validateManifest({ ...current, anchor: nextAnchor });
  const anchorIssues = issues.filter((issue) => issue.path.startsWith("anchor."));
  if (anchorIssues.length > 0) {
    return {
      requestId,
      operation: "move",
      workspace: root,
      ok: false,
      diagnostics: anchorIssues.map((issue) => ({
        code: "invalid-move",
        path: issue.path,
        message: issue.message
      }))
    };
  }

  const sourceAfter = updateManifest(sourceBefore, (manifest) => ({
    ...manifest,
    anchor: nextAnchor
  }));
  writeAtomically(sourcePath, sourceAfter);

  const restoreMoveCandidate = () => {
    writeAtomically(sourcePath, sourceBefore);
    if (runtimeManifestBefore === null) {
      try {
        unlinkSync(runtimeManifestPath);
      } catch {
        // The runtime manifest was not present before the move.
      }
    } else {
      writeAtomically(runtimeManifestPath, runtimeManifestBefore);
    }
  };

  let result;
  try {
    result = runWorkspace(root, requestId, options);
  } catch (error) {
    restoreMoveCandidate();
    return {
      requestId,
      operation: "move",
      workspace: root,
      ok: false,
      diagnostics: [{
        code: "move-failed",
        path: ".render",
        message: `move could not be applied: ${error.message}`
      }]
    };
  }

  if (!result.ok) {
    restoreMoveCandidate();
    return { ...result, operation: "move" };
  }

  return { ...result, operation: "move", anchor: nextAnchor };
}

export function resizeWorkspace(workspace, { width, height } = {}, requestId = randomUUID()) {
  const root = path.resolve(workspace);
  const check = checkWorkspace(root, requestId);
  if (!check.ok) return { ...check, operation: "resize" };
  const { manifest } = check.candidate;
  const adjustable = manifest.adjustable;
  if (!adjustable?.enabled) return {
    requestId,
    operation: "resize",
    workspace: root,
    ok: false,
    diagnostics: [{ code: "resize-disabled", path: "adjustable.enabled", message: "widget does not declare adjustable resizing" }]
  };
  const invalidDimension = ["width", "height"].find((axis) => {
    const value = { width, height }[axis];
    return value !== undefined && value !== null && (!Number.isFinite(Number(value)) || Number(value) <= 0);
  });
  if (invalidDimension) return {
    requestId,
    operation: "resize",
    workspace: root,
    ok: false,
    diagnostics: [{
      code: "invalid-size",
      path: invalidDimension,
      message: `${invalidDimension} must be a finite positive number`
    }]
  };
  const current = readPreferences(root);
  const next = {
    ...current,
    width: clampDimension(width ?? current.width ?? manifest.size.width, adjustable, "width"),
    height: clampDimension(height ?? current.height ?? manifest.size.height, adjustable, "height")
  };
  writePreferences(root, next);
  const launched = runWorkspace(root, requestId);
  return { ...launched, operation: "resize", preferences: next };
}

export function setWidgetMode(workspace, mode = "auto", requestId = randomUUID()) {
  const root = path.resolve(workspace);
  const check = checkWorkspace(root, requestId);
  if (!check.ok) return { ...check, operation: "mode" };
  const { manifest } = check.candidate;
  const modes = manifest.adjustable?.responsive?.modes ?? {};
  if (mode !== "auto" && !Object.hasOwn(modes, mode)) {
    return {
      requestId,
      operation: "mode",
      workspace: root,
      ok: false,
      diagnostics: [{ code: "invalid-mode", path: "adjustable.responsive.modes", message: `mode '${mode}' is not declared by the widget` }]
    };
  }
  const current = readPreferences(root);
  const selected = modes[mode];
  const next = {
    ...current,
    mode,
    width: selected ? Math.max(current.width ?? manifest.size.width, selected.minWidth) : current.width,
    height: selected ? Math.max(current.height ?? manifest.size.height, selected.minHeight) : current.height
  };
  writePreferences(root, next);
  const launched = runWorkspace(root, requestId);
  return { ...launched, operation: "mode", preferences: next };
}

export function resetWidgetSize(workspace, requestId = randomUUID()) {
  const root = path.resolve(workspace);
  const check = checkWorkspace(root, requestId);
  if (!check.ok) return { ...check, operation: "reset-size" };
  const next = { ...readPreferences(root), width: null, height: null };
  writePreferences(root, next);
  const launched = runWorkspace(root, requestId);
  return { ...launched, operation: "reset-size", preferences: next };
}

function clampDimension(value, adjustable, axis) {
  const minimum = adjustable.minSize?.[axis] ?? 1;
  const maximum = adjustable.maxSize?.[axis] ?? Number.POSITIVE_INFINITY;
  return Math.min(Math.max(Number(value), minimum), maximum);
}

export function rollbackWorkspace(workspace, version, requestId = randomUUID(), options = {}) {
  const root = path.resolve(workspace);
  const status = statusWorkspace(root, requestId);
  if (!status.ok) return { ...status, operation: "rollback" };
  const target = version ?? previousVersion(status.state);
  if (!target) {
    return {
      requestId,
      operation: "rollback",
      workspace: root,
      ok: false,
      diagnostics: [{
        code: "no-rollback-target",
        path: ".render/snapshots",
        message: "no earlier successful snapshot is available"
      }]
    };
  }

  const hostPath = options.hostPath === undefined ? findHostPath() : options.hostPath;
  if (!hostPath || !existsSync(hostPath)) {
    return {
      requestId,
      operation: "rollback",
      workspace: root,
      ok: false,
      diagnostics: [{
        code: "host-not-built",
        path: ".build/debug/RenderHost.app/Contents/MacOS/RenderHost",
        message: "run npm run package:host before rolling back a native widget"
      }]
    };
  }

  const restored = restoreSnapshot(root, target, requestId);
  if (!restored.ok) return restored;
  if (isNativeHost(hostPath) && options.supervised !== false) {
    const launched = launchNativeSupervisor(root, hostPath);
    if (!launched.ok) {
      recordFailure(root, launched.diagnostics, requestId);
      return {
        ...launched,
        operation: "rollback",
        workspace: root
      };
    }
    stopPreviousHost(root);
    updateState(root, {
      ...restored.state,
      status: "running",
      running: true,
      lifecycleState: "running",
      stopRequested: false,
      processId: launched.processId,
      workerProcessId: launched.worker?.processId ?? null,
      workerStatePath: launched.workerStatePath,
      hostLogPath: launched.hostLogPath,
      lastTransitionAt: new Date().toISOString()
    }, {
      requestId,
      event: "rollback.started",
      reason: "restored last-known-good snapshot is running",
      to: "running"
    });
    return {
      ...restored,
      running: true,
      processId: launched.processId,
      workerProcessId: launched.worker?.processId ?? null,
      worker: launched.worker,
      workerStatePath: launched.workerStatePath,
      hostLogPath: launched.hostLogPath
    };
  }
  stopPreviousHost(root);
  const hostLogPath = createHostLogPath(root);
  const logHandle = openSync(hostLogPath, "a");
  let child;
  try {
    child = spawn(hostPath, ["--workspace", root], {
      detached: true,
      stdio: ["ignore", logHandle, logHandle],
      env: { ...process.env, RENDER_WORKSPACE: root }
    });
  } finally {
    closeSync(logHandle);
  }
  child.unref();
  updateState(root, { ...restored.state, status: "running", running: true, lifecycleState: "running", stopRequested: false, processId: child.pid, workerProcessId: null, hostLogPath, lastTransitionAt: new Date().toISOString() }, {
    requestId,
    event: "rollback.started",
    reason: "restored last-known-good snapshot is running",
    to: "running"
  });
  return { ...restored, running: true, processId: child.pid, hostLogPath };
}

function createHostLogPath(root) {
  return path.join(root, ".render", "logs", `host-${randomUUID()}.log`);
}

export function stopWorkspace(workspace, requestId = randomUUID()) {
  const root = path.resolve(workspace);
  const status = statusWorkspace(root, requestId);
  if (!status.ok) return { ...status, operation: "stop" };

  const processId = status.state.processId;
  if (processId && processId !== process.pid) {
    try {
      process.kill(processId);
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  }

  const state = markWorkspaceStopped(root, true, requestId);
  return {
    requestId,
    operation: "stop",
    workspace: root,
    ok: true,
    stopped: Boolean(processId),
    state,
    diagnostics: []
  };
}

export function watchWorkspace(workspace, requestId = randomUUID(), onResult = () => {}, options = {}) {
  const root = path.resolve(workspace);
  const initial = runWorkspace(root, requestId, options);
  if (!initial.ok) return { initial, close: () => {} };

  let debounceTimer;
  const watcher = watch(root, { persistent: true }, (_event, filename) => {
    if (filename && String(filename) !== "widget.tsx") return;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      onResult(runWorkspace(root, undefined, options));
    }, 50);
  });
  return {
    initial,
    close: () => {
      clearTimeout(debounceTimer);
      watcher.close();
      stopPreviousHost(root);
    }
  };
}


export function findHostPath(rootDirectory = repositoryRoot) {
  const configured = process.env.RENDER_HOST_PATH;
  if (configured && existsSync(configured)) return configured;

  const packaged = [
    path.join(rootDirectory, ".build/debug/RenderHost.app/Contents/MacOS/RenderHost"),
    path.join(rootDirectory, ".build/arm64-apple-macosx/debug/RenderHost.app/Contents/MacOS/RenderHost")
  ].find((candidate) => existsSync(candidate)) ?? null;
  const raw = [
    path.join(rootDirectory, ".build/debug/RenderHost"),
    path.join(rootDirectory, ".build/arm64-apple-macosx/debug/RenderHost")
  ].find((candidate) => existsSync(candidate)) ?? null;

  return selectHostPath(packaged, raw);
}

export function selectHostPath(packaged, raw) {
  if (!packaged || !raw) return packaged ?? raw;
  try {
    return statSync(packaged).mtimeMs >= statSync(raw).mtimeMs ? packaged : raw;
  } catch {
    return packaged;
  }
}

function isNativeHost(hostPath) {
  return typeof hostPath === "string" && existsSync(hostPath) && path.basename(hostPath) === "RenderHost";
}

function previousVersion(state) {
  const versions = state.successfulVersions ?? [];
  for (let index = versions.length - 1; index >= 0; index -= 1) {
    if (versions[index] !== state.activeVersion) return versions[index];
  }
  return null;
}

function stopPreviousHost(root) {
  const status = statusWorkspace(root);
  const processId = status.ok ? status.state.processId : null;
  if (!processId || processId === process.pid) return;
  try {
    process.kill(processId);
  } catch (error) {
    if (error.code !== "ESRCH") throw error;
  }
}

function updateState(root, state, transition = {}) {
  return persistLifecycleState(root, state, transition);
}

function writeAtomically(filePath, data) {
  const temporaryPath = `${filePath}.${randomUUID()}.tmp`;
  writeFileSync(temporaryPath, data, "utf8");
  renameSync(temporaryPath, filePath);
}
