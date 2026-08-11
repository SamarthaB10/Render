import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, renameSync, statSync, unlinkSync, watch, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as sdk from "../packages/sdk/src/index.ts";
import { buildTsxRuntimeTree } from "./tsx-runtime.mjs";
import {
  checkWorkspace,
  markWorkspaceStopped,
  promoteSnapshot,
  recordFailure,
  restoreSnapshot,
  statusWorkspace
} from "./workspace.mjs";
import { persistLifecycleState } from "./lifecycle.mjs";
import { extractManifest, updateManifest, validateManifest } from "./manifest.mjs";
import { canonicalIconName } from "../packages/sdk/src/icon-catalog.ts";
import { readPreferences, writePreferences } from "./preferences.mjs";
import { validateContractDefinition } from "./widget-contract.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Receipt: perf/receipts/phase8-worker.json
const SUPERVISOR_STARTUP_TIMEOUT_MS = 5000;
const SUPPORTED_ACTIONS = new Set(sdk.WIDGET_ACTION_NAMES);
const SUPPORTED_PROVIDERS = new Set(sdk.WIDGET_PROVIDER_NAMES);

export function buildRuntimeTree(source, filename = "widget.tsx", options = {}) {
  const manifest = extractManifest(source);
  const [manifestIssue] = validateManifest(manifest);
  if (manifestIssue) throw new Error(`${manifestIssue.path}: ${manifestIssue.message}`);
  const mode = options.mode ?? manifest.adjustable?.responsive?.default ?? "auto";
  const tree = buildTsxRuntimeTree(source, { sdk, filename, renderContext: { mode, size: options.size } });
  const subscriptions = new Set(manifest.subscribe);
  const accounts = new Map((manifest.accounts ?? []).map((account) => [account.connector, new Set(account.scopes)]));
  validateRuntimeTree(tree, "root", subscriptions, new Set(manifest.capabilities), accounts, new Set(manifest.assets ?? []));
  const [contractIssue] = validateContractDefinition("WidgetNode", tree);
  if (contractIssue) throw new Error(`${contractIssue.path}: ${contractIssue.message}`);
  return JSON.parse(JSON.stringify(materializeWidgetState(tree, options.state ?? {}, "root")));
}

export function prepareRun(workspace, requestId = randomUUID()) {
  const check = checkWorkspace(workspace, requestId);
  if (!check.ok) return { ...check, operation: "run" };

  const root = path.resolve(workspace);
  const sourcePath = path.join(root, "widget.tsx");
  const source = readFileSync(sourcePath, "utf8");
  const manifest = extractManifest(source);
  let tree;
  try {
    tree = buildRuntimeTree(source, sourcePath);
  } catch (error) {
    return {
      requestId,
      operation: "run",
      workspace: root,
      ok: false,
      diagnostics: [{ code: "runtime-error", path: "widget.tsx", message: error.message }]
    };
  }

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

  const source = readFileSync(path.join(root, "widget.tsx"), "utf8");
  const manifest = extractManifest(source);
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
  const current = extractManifest(sourceBefore);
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
  const manifest = extractManifest(readFileSync(path.join(root, "widget.tsx"), "utf8"));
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
  const manifest = extractManifest(readFileSync(path.join(root, "widget.tsx"), "utf8"));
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
      if (status.state.running === true && status.state.activeVersion === target && status.state.processId) {
        const fallbackState = updateState(root, {
          ...status.state,
          status: "running",
          running: true,
          lifecycleState: "running",
          stopRequested: false,
          lastFailure: { at: new Date().toISOString(), diagnostics: launched.diagnostics }
        }, {
          requestId,
          event: "rollback.failed",
          reason: "last-known-good files restored while the existing host remained active",
          to: "running",
          diagnostics: launched.diagnostics
        });
        return {
          ...launched,
          operation: "rollback",
          workspace: root,
          state: fallbackState,
          running: true,
          processId: status.state.processId,
          activeVersion: target,
          lastKnownGoodVersion: target
        };
      }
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

function validateRuntimeTree(node, pathName, subscriptions, capabilities, accounts, assets) {
  if (!node || typeof node !== "object") {
    throw new Error(`${pathName}: render() must return a widget node`);
  }
  const kinds = new Set(sdk.WIDGET_NODE_KINDS);
  if (!kinds.has(node.kind)) {
    throw new Error(`${pathName}.kind: unknown widget primitive`);
  }
  if (node.key !== undefined && !(["string", "number"].includes(typeof node.key))) {
    throw new Error(`${pathName}.key: keys must be strings or numbers`);
  }
  const containers = new Set(["column", "row", "stack", "box", "glassPanel", "mediaCard", "scrollView", "grid", "button", "gradient", "clip", "transform"]);
  if (containers.has(node.kind) && node.text !== undefined) {
    throw new Error(`${pathName}.text: container nodes cannot define text`);
  }
  if (!containers.has(node.kind) && node.children !== undefined && node.children.length > 0) {
    throw new Error(`${pathName}.children: leaf nodes cannot define children`);
  }
  if (node.children !== undefined) {
    if (!Array.isArray(node.children)) throw new Error(`${pathName}.children: must be an array`);
    const childKeys = new Set();
    node.children.forEach((child, index) => validateRuntimeTree(child, `${pathName}.children[${index}]`, subscriptions, capabilities, accounts, assets));
    node.children.forEach((child, index) => {
      if (child.key === undefined) return;
      const key = `${typeof child.key}:${String(child.key)}`;
      if (childKeys.has(key)) throw new Error(`${pathName}.children[${index}].key: sibling keys must be unique`);
      childKeys.add(key);
    });
  }
  if (node.provider !== undefined && (typeof node.provider !== "string" || node.provider.length === 0)) {
    throw new Error(`${pathName}.provider: provider bindings require a name`);
  }
  if (node.provider !== undefined && !subscriptions.has(node.provider)) {
    throw new Error(`${pathName}.provider: ${node.provider} must be listed in manifest.subscribe`);
  }
  if (node.provider !== undefined && !SUPPORTED_PROVIDERS.has(node.provider)) {
    throw new Error(`${pathName}.provider: unsupported provider '${node.provider}'; use render sdk list to choose a host provider`);
  }
  const providerConnector = connectorForName(node.provider);
  if (providerConnector && !accounts.has(providerConnector)) {
    throw new Error(`${pathName}.provider: ${node.provider} requires a ${providerConnector} account requirement; add manifest.accounts and ask the user for permission`);
  }
  if (providerConnector === "reminders" && !accounts.get(providerConnector).has("reminders.read")) {
    throw new Error(`${pathName}.provider: ${node.provider} requires the reminders.read scope; add it to manifest.accounts and ask the user for permission`);
  }
  if (["text", "textField", "textArea"].includes(node.kind) && (typeof node.text !== "string" || node.text.length === 0) && node.provider === undefined && node.state === undefined) {
    throw new Error(`${pathName}.text: text nodes require text or a provider`);
  }
  if (node.kind === "textEditor" && node.text !== undefined && typeof node.text !== "string") {
    throw new Error(`${pathName}.text: textEditor content must be a string`);
  }
  if (node.placeholder !== undefined && (node.kind !== "textEditor" || typeof node.placeholder !== "string")) {
    throw new Error(`${pathName}.placeholder: only textEditor nodes may define a string placeholder`);
  }
  if (node.dateTimeMode !== undefined && !["date", "time", "dateTime"].includes(node.dateTimeMode)) {
    throw new Error(`${pathName}.dateTimeMode: mode must be date, time, or dateTime`);
  }
  if (node.kind === "dateTime" && (typeof node.dateTime !== "string" || !Number.isFinite(Date.parse(node.dateTime)))) {
    throw new Error(`${pathName}.dateTime: DateTime nodes require a valid ISO date-time string`);
  }
  if (node.kind === "dateTimePicker" && node.dateTime !== undefined && (typeof node.dateTime !== "string" || !Number.isFinite(Date.parse(node.dateTime)))) {
    throw new Error(`${pathName}.dateTime: DateTimePicker values must be valid ISO date-time strings`);
  }
  if (!new Set(["dateTime", "dateTimePicker"]).has(node.kind) && node.dateTime !== undefined) {
    throw new Error(`${pathName}.dateTime: only dateTime nodes may define a date-time value`);
  }
  if (!new Set(["dateTime", "dateTimePicker"]).has(node.kind) && node.dateTimeMode !== undefined) {
    throw new Error(`${pathName}.dateTimeMode: only dateTime nodes may define a date-time mode`);
  }
  if (node.kind === "toggle" && node.value !== 0 && node.value !== 1) {
    throw new Error(`${pathName}.value: toggle value must be boolean`);
  }
  if (node.kind === "timer" && (!Number.isInteger(node.durationSeconds) || node.durationSeconds <= 0)) {
    throw new Error(`${pathName}.durationSeconds: timer duration must be a positive integer in seconds`);
  }
  if (node.kind === "taskList") {
    if (!Array.isArray(node.tasks)) throw new Error(`${pathName}.tasks: task lists require an array of items`);
    const ids = new Set();
    node.tasks.forEach((task, index) => {
      if (!task || typeof task !== "object") throw new Error(`${pathName}.tasks[${index}]: task must be an object`);
      if (typeof task.id !== "string" || task.id.length === 0) throw new Error(`${pathName}.tasks[${index}].id: task id must be non-empty`);
      if (ids.has(task.id)) throw new Error(`${pathName}.tasks[${index}].id: task ids must be unique`);
      ids.add(task.id);
      if (typeof task.text !== "string" || task.text.length === 0) throw new Error(`${pathName}.tasks[${index}].text: task text must be non-empty`);
      if (task.completed !== undefined && typeof task.completed !== "boolean") throw new Error(`${pathName}.tasks[${index}].completed: task completion must be boolean`);
    });
  }
  if (node.kind === "calendar") validateCalendarNode(node, pathName);
  if (node.kind !== "calendar" && (
    node.calendarSource !== undefined
    || node.calendarCollections !== undefined
    || node.calendarItems !== undefined
    || node.selectedDate !== undefined
  )) {
    throw new Error(`${pathName}: calendar fields may only be used by calendar nodes`);
  }
  if (node.kind === "list") {
    if (node.provider === undefined && !Array.isArray(node.items)) {
      throw new Error(`${pathName}.items: list nodes require an array of items or a provider`);
    }
    if (node.items !== undefined) validateListItems(node.items, `${pathName}.items`);
  }
  if (node.kind === "visualizer") {
    if (node.visualizerMode !== undefined && !new Set(["bars", "waveform", "rings"]).has(node.visualizerMode)) {
      throw new Error(`${pathName}.visualizerMode: mode must be bars, waveform, or rings`);
    }
    if (node.visualizerTempo !== undefined && (typeof node.visualizerTempo !== "number" || !Number.isFinite(node.visualizerTempo) || node.visualizerTempo <= 0)) {
      throw new Error(`${pathName}.visualizerTempo: tempo must be a positive number`);
    }
  }
  if (node.kind !== "visualizer" && (node.visualizerMode !== undefined || node.visualizerTempo !== undefined)) {
    throw new Error(`${pathName}: visualizer fields may only be used by visualizer nodes`);
  }
  if (node.kind !== "list" && node.items !== undefined) {
    throw new Error(`${pathName}.items: only list nodes may define items`);
  }
  if (node.kind === "youtubePlayer") {
    if (!capabilities.has("network")) {
      throw new Error(`${pathName}: YouTubePlayer requires the \"network\" capability; add it to manifest.capabilities and ask the user for permission`);
    }
    if (node.videoId === undefined && node.allowLinkInput !== true) {
      throw new Error(`${pathName}.videoId: YouTubePlayer requires a video ID or allowLinkInput: true`);
    }
    if (node.videoId !== undefined && (typeof node.videoId !== "string" || !/^[A-Za-z0-9_-]{11}$/.test(node.videoId))) {
      throw new Error(`${pathName}.videoId: YouTubePlayer requires an 11-character YouTube video ID`);
    }
    if (node.allowLinkInput !== undefined && typeof node.allowLinkInput !== "boolean") {
      throw new Error(`${pathName}.allowLinkInput: YouTubePlayer allowLinkInput must be boolean`);
    }
    if (node.autoplay !== undefined && typeof node.autoplay !== "boolean") {
      throw new Error(`${pathName}.autoplay: YouTubePlayer autoplay must be boolean`);
    }
    if (node.controls !== undefined && typeof node.controls !== "boolean") {
      throw new Error(`${pathName}.controls: YouTubePlayer controls must be boolean`);
    }
    if (node.startSeconds !== undefined && (!Number.isFinite(node.startSeconds) || node.startSeconds < 0)) {
      throw new Error(`${pathName}.startSeconds: YouTubePlayer startSeconds must be a non-negative number`);
    }
  }
  if (node.kind !== "youtubePlayer" && (node.videoId !== undefined || node.allowLinkInput !== undefined || node.autoplay !== undefined || node.controls !== undefined || node.startSeconds !== undefined)) {
    throw new Error(`${pathName}: YouTubePlayer fields may only be used by youtubePlayer nodes`);
  }
  if ((node.kind === "gauge" || node.kind === "progress")) {
    const hasProvider = typeof node.provider === "string" && node.provider.length > 0;
    const hasValue = typeof node.value === "number";
    if ((!hasProvider && !hasValue) || typeof node.maximum !== "number" || !Number.isFinite(node.maximum) || node.maximum <= 0) {
      throw new Error(`${pathName}: ${node.kind} nodes require a provider or value and a positive maximum`);
    }
    if (hasValue && (!Number.isFinite(node.value) || node.value < 0 || node.value > node.maximum)) {
      throw new Error(`${pathName}.value: ${node.kind} value must be between zero and maximum`);
    }
  }
  if (node.kind === "slider") validateSlider(node, pathName);
  if (node.kind === "countdown") validateCountdown(node, pathName);
  if (node.kind === "icon" && (typeof node.name !== "string" || node.name.length === 0)) {
    throw new Error(`${pathName}.name: icon nodes require a non-empty symbol name`);
  }
  if (node.kind === "icon" && canonicalIconName(node.name) === null) {
    throw new Error(`${pathName}.name: unknown SDK icon '${node.name}'; use render sdk describe Icon for the deterministic catalog`);
  }
  if (node.kind === "image") {
    if (!node.source || typeof node.source !== "object") throw new Error(`${pathName}.source: image nodes require an explicit source`);
    const sourceKinds = new Set(["asset", "url", "provider"]);
    if (!sourceKinds.has(node.source.kind)) throw new Error(`${pathName}.source.kind: image source kind must be asset, url, or provider`);
    const sourceValue = node.source.kind === "url" ? node.source.url : node.source.name;
    if (typeof sourceValue !== "string" || sourceValue.length === 0) throw new Error(`${pathName}.source: image source value must be non-empty`);
    if (node.source.kind === "url" && !capabilities.has("network")) throw new Error(`${pathName}.source: URL images require the manifest capability \"network\" and user permission`);
    validateImageOptions(node.options, `${pathName}.options`);
    if (node.source.kind !== "asset") throw new Error(`${pathName}.source.kind: ${node.source.kind} image sources are deferred until their capability-backed provider ships; use an asset source`);
    if (!assets.has(node.source.name)) throw new Error(`${pathName}.source.name: image asset '${node.source.name}' must be listed in manifest.assets`);
  }
  if (node.kind === "gradient") validateGradient(node, pathName);
  if (node.kind === "texture") validateTexture(node, pathName);
  if (node.kind === "transform") validateTransform(node.transform, `${pathName}.transform`);
  if (node.kind === "divider" && node.orientation !== "horizontal" && node.orientation !== "vertical") {
    throw new Error(`${pathName}.orientation: divider orientation must be horizontal or vertical`);
  }
  if (node.kind === "grid" && (!Number.isInteger(node.columns) || node.columns <= 0)) {
    throw new Error(`${pathName}.columns: grid columns must be a positive integer`);
  }
  if (node.kind === "segmentedProgress") validateSegmentedProgress(node, pathName, subscriptions, capabilities, accounts);
  if (node.kind === "spectrum") validateSpectrum(node, pathName);
  if (node.state !== undefined) validateStateReference(node, pathName);
  if (node.disabled !== undefined) {
    if (!["button", "slider", "countdown", "textField", "textArea", "toggle"].includes(node.kind)) {
      throw new Error(`${pathName}.disabled: only interactive controls may be disabled`);
    }
    if (typeof node.disabled !== "boolean") throw new Error(`${pathName}.disabled: disabled must be boolean`);
  }
  if (node.minimum !== undefined && !["slider", "countdown"].includes(node.kind)) throw new Error(`${pathName}.minimum: only slider and countdown nodes may define minimum`);
  if (node.step !== undefined && !["slider", "countdown"].includes(node.kind)) throw new Error(`${pathName}.step: only slider and countdown nodes may define step`);
  if (node.action !== undefined) {
    if (node.kind !== "button") throw new Error(`${pathName}.action: only button nodes may define an action`);
    validateAction(node.action, `${pathName}.action`, accounts);
  }
  if (node.animation !== undefined) validateAnimation(node.animation, `${pathName}.animation`);
  validateStyle(node.style, `${pathName}.style`);
}

function validateCalendarNode(node, pathName) {
  const hasSource = node.calendarSource !== undefined;
  const hasLiterals = node.calendarCollections !== undefined || node.calendarItems !== undefined;
  if (hasSource && hasLiterals) {
    throw new Error(`${pathName}: calendar nodes must use either a source role or literal collections and items, not both`);
  }
  if (!hasSource && (!Array.isArray(node.calendarCollections) || !Array.isArray(node.calendarItems))) {
    throw new Error(`${pathName}: calendar nodes require a source role or literal collections and items`);
  }
  if (hasSource && (
    !node.calendarSource
    || typeof node.calendarSource !== "object"
    || typeof node.calendarSource.role !== "string"
    || node.calendarSource.role.trim().length === 0
  )) {
    throw new Error(`${pathName}.calendarSource.role: calendar source role must be non-empty`);
  }
  if (node.selectedDate !== undefined && !isISOCalendarDate(node.selectedDate)) {
    throw new Error(`${pathName}.selectedDate: selectedDate must be a valid ISO calendar date`);
  }

  const collectionIDs = new Set();
  for (const [index, collection] of (node.calendarCollections ?? []).entries()) {
    const collectionPath = `${pathName}.calendarCollections[${index}]`;
    if (!collection || typeof collection !== "object") throw new Error(`${collectionPath}: calendar collection must be an object`);
    if (typeof collection.id !== "string" || collection.id.length === 0) throw new Error(`${collectionPath}.id: calendar collection id must be non-empty`);
    if (collectionIDs.has(collection.id)) throw new Error(`${collectionPath}.id: calendar collection ids must be unique`);
    collectionIDs.add(collection.id);
    if (typeof collection.title !== "string" || collection.title.length === 0) throw new Error(`${collectionPath}.title: calendar collection title must be non-empty`);
    if (typeof collection.color !== "string" || collection.color.length === 0) throw new Error(`${collectionPath}.color: calendar collection color must be non-empty`);
  }

  const itemIDs = new Set();
  for (const [index, item] of (node.calendarItems ?? []).entries()) {
    const itemPath = `${pathName}.calendarItems[${index}]`;
    if (!item || typeof item !== "object") throw new Error(`${itemPath}: calendar item must be an object`);
    if (typeof item.id !== "string" || item.id.length === 0) throw new Error(`${itemPath}.id: calendar item id must be non-empty`);
    if (itemIDs.has(item.id)) throw new Error(`${itemPath}.id: calendar item ids must be unique`);
    itemIDs.add(item.id);
    if (!collectionIDs.has(item.collectionId)) throw new Error(`${itemPath}.collectionId: calendar item collectionId must name a declared collection`);
    if (typeof item.title !== "string" || item.title.length === 0) throw new Error(`${itemPath}.title: calendar item title must be non-empty`);
    validateCalendarSchedule(item.schedule, `${itemPath}.schedule`);
    validateCalendarRecurrence(item.recurrence, `${itemPath}.recurrence`);
    if (item.recurrence?.end?.kind === "until"
      && item.recurrence.end.date < calendarScheduleStartDate(item.schedule)) {
      throw new Error(`${itemPath}.recurrence.end.date: calendar recurrence until date must be on or after the first scheduled date`);
    }
  }
}

function calendarScheduleStartDate(schedule) {
  if (schedule.kind === "allDay") return schedule.startDate;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: schedule.timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date(schedule.start));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function validateCalendarRecurrence(recurrence, pathName) {
  if (recurrence === undefined) return;
  if (!recurrence || typeof recurrence !== "object") throw new Error(`${pathName}: calendar recurrence must be an object`);
  if (!["daily", "weekly", "monthly", "yearly"].includes(recurrence.frequency)) {
    throw new Error(`${pathName}.frequency: calendar recurrence frequency must be daily, weekly, monthly, or yearly`);
  }
  if (recurrence.interval !== undefined && (!Number.isInteger(recurrence.interval) || recurrence.interval < 1)) {
    throw new Error(`${pathName}.interval: calendar recurrence interval must be an integer greater than zero`);
  }
  if (recurrence.end?.kind === "until" && !isISOCalendarDate(recurrence.end.date)) {
    throw new Error(`${pathName}.end.date: calendar recurrence until date must be a valid ISO calendar date`);
  }
  if (recurrence.end?.kind === "count" && (!Number.isInteger(recurrence.end.count) || recurrence.end.count < 1)) {
    throw new Error(`${pathName}.end.count: calendar recurrence count must be an integer greater than zero`);
  }
}

function validateCalendarSchedule(schedule, pathName) {
  if (!schedule || typeof schedule !== "object") throw new Error(`${pathName}: calendar schedule must be an object`);
  if (schedule.kind === "timed") {
    const start = Date.parse(schedule.start);
    const end = Date.parse(schedule.end);
    if (!Number.isFinite(start)) throw new Error(`${pathName}.start: timed schedule start must be a valid ISO date-time string`);
    if (!Number.isFinite(end)) throw new Error(`${pathName}.end: timed schedule end must be a valid ISO date-time string`);
    if (end <= start) throw new Error(`${pathName}.end: timed schedule end must be after start`);
    if (!isTimeZone(schedule.timeZone)) throw new Error(`${pathName}.timeZone: timed schedule timeZone must be an IANA time-zone identifier`);
    return;
  }
  if (schedule.kind === "allDay") {
    if (!isISOCalendarDate(schedule.startDate)) throw new Error(`${pathName}.startDate: all-day schedule startDate must be a valid ISO calendar date`);
    if (!isISOCalendarDate(schedule.endDateExclusive)) throw new Error(`${pathName}.endDateExclusive: all-day schedule endDateExclusive must be a valid ISO calendar date`);
    if (schedule.endDateExclusive <= schedule.startDate) throw new Error(`${pathName}.endDateExclusive: all-day schedule endDateExclusive must be after startDate`);
    return;
  }
  throw new Error(`${pathName}.kind: calendar schedule kind must be timed or allDay`);
}

function isISOCalendarDate(value) {
  if (typeof value !== "string") return false;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  if (month < 1 || month > 12) return false;
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day >= 1 && day <= daysInMonth[month - 1];
}

function isTimeZone(value) {
  if (typeof value !== "string" || value.length === 0) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format();
    return true;
  } catch {
    return false;
  }
}

function validateStateReference(node, pathName) {
  const statePath = `${pathName}.state`;
  if (!node.state || typeof node.state !== "object" || Array.isArray(node.state)) {
    throw new Error(`${statePath}: state reference must be an object`);
  }
  validateKeys(node.state, ["key", "initial"], statePath);
  if (typeof node.state.key !== "string" || node.state.key.length === 0) {
    throw new Error(`${statePath}.key: state keys must be non-empty strings`);
  }
  if (!isJsonValue(node.state.initial)) {
    throw new Error(`${statePath}.initial: state defaults must be JSON-compatible`);
  }
  if (!["text", "textField", "textArea", "toggle", "slider", "countdown", "gauge", "progress", "segmentedProgress"].includes(node.kind)) {
    throw new Error(`${statePath}: state bindings are not supported by ${node.kind} nodes`);
  }
  if (["textField", "textArea"].includes(node.kind) && typeof node.state.initial !== "string") {
    throw new Error(`${statePath}.initial: ${node.kind} state must start as a string`);
  }
  if (node.kind === "toggle" && typeof node.state.initial !== "boolean") {
    throw new Error(`${statePath}.initial: toggle state must start as a boolean`);
  }
  if (["slider", "countdown", "gauge", "progress", "segmentedProgress"].includes(node.kind)
      && (typeof node.state.initial !== "number" || !Number.isFinite(node.state.initial))) {
    throw new Error(`${statePath}.initial: ${node.kind} state must start as a finite number`);
  }
  const minimum = ["slider", "countdown"].includes(node.kind) ? node.minimum : 0;
  if (["slider", "countdown", "gauge", "progress", "segmentedProgress"].includes(node.kind)
      && (typeof minimum !== "number" || !Number.isFinite(minimum)
        || typeof node.maximum !== "number" || !Number.isFinite(node.maximum) || node.maximum <= minimum
        || node.state.initial < minimum || node.state.initial > node.maximum)) {
    const rangeMessage = node.kind === "countdown" ? "within its declared range" : "between zero and maximum";
    throw new Error(`${statePath}.initial: ${node.kind} state must be ${rangeMessage}`);
  }
  if (node.kind === "text" && !["string", "number", "boolean"].includes(typeof node.state.initial)) {
    throw new Error(`${statePath}.initial: text state must start as a string, number, or boolean`);
  }
}

function materializeWidgetState(node, persisted, pathName) {
  const next = {
    ...node,
    children: node.children?.map((child, index) => materializeWidgetState(child, persisted, `${pathName}.children[${index}]`))
  };
  if (node.state === undefined) return next;

  const persistedValue = Object.prototype.hasOwnProperty.call(persisted, node.state.key)
    ? persisted[node.state.key]
    : undefined;
  const value = persistedValue !== undefined && isValidStateValue(node, persistedValue)
    ? persistedValue
    : node.state.initial;
  if (node.kind === "text") {
    next.text = String(value);
  } else if (node.kind === "textField" || node.kind === "textArea") {
    next.text = value;
  } else if (node.kind === "toggle") {
    next.value = value ? 1 : 0;
  } else {
    next.value = value;
  }
  return next;
}

function isValidStateValue(node, value) {
  if (node.kind === "text") {
    return ["string", "number", "boolean"].includes(typeof value)
      && (typeof value !== "number" || Number.isFinite(value));
  }
  if (node.kind === "textField" || node.kind === "textArea") return typeof value === "string";
  if (node.kind === "toggle") return typeof value === "boolean";
  const minimum = ["slider", "countdown"].includes(node.kind) ? node.minimum : 0;
  return typeof value === "number"
    && Number.isFinite(value)
    && typeof node.maximum === "number"
    && Number.isFinite(node.maximum)
    && typeof minimum === "number"
    && Number.isFinite(minimum)
    && node.maximum > minimum
    && value >= minimum
    && value <= node.maximum;
}

function isJsonValue(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  return value !== null && typeof value === "object"
    && Object.values(value).every(isJsonValue);
}

function validateGradient(node, pathName) {
  if (!Array.isArray(node.stops) || node.stops.length < 2) {
    throw new Error(`${pathName}.stops: gradient requires at least two color stops`);
  }
  let previousPosition = -Infinity;
  node.stops.forEach((stop, index) => {
    const stopPath = `${pathName}.stops[${index}]`;
    if (!stop || typeof stop !== "object" || Array.isArray(stop)) throw new Error(`${stopPath}: gradient stop must be an object`);
    validateKeys(stop, ["color", "position"], stopPath);
    if (typeof stop.color !== "string" || stop.color.length === 0) throw new Error(`${stopPath}.color: gradient stop color must be a non-empty string`);
    if (typeof stop.position !== "number" || !Number.isFinite(stop.position) || stop.position < 0 || stop.position > 1) {
      throw new Error(`${stopPath}.position: gradient stop position must be a finite number between zero and one`);
    }
    if (stop.position < previousPosition) throw new Error(`${stopPath}.position: gradient stops must be ordered by position`);
    previousPosition = stop.position;
  });
}

function validateTexture(node, pathName) {
  const sourcePath = `${pathName}.source`;
  const source = node.source;
  if (!source || typeof source !== "object" || Array.isArray(source)) throw new Error(`${sourcePath}: texture nodes require a source`);
  validateKeys(source, ["kind", "name"], sourcePath);
  if (source.kind !== "builtin" && source.kind !== "asset") throw new Error(`${sourcePath}.kind: texture source kind must be builtin or asset`);
  if (typeof source.name !== "string" || source.name.length === 0) throw new Error(`${sourcePath}.name: texture source name must be non-empty`);
  if (source.kind === "builtin" && source.name !== "grain" && source.name !== "grid") {
    throw new Error(`${sourcePath}.name: built-in texture name must be grain or grid`);
  }
}

function validateTransform(transform, pathName) {
  if (!transform || typeof transform !== "object" || Array.isArray(transform)) throw new Error(`${pathName}: transform must be an object`);
  validateKeys(transform, ["rotation", "scale", "offsetX", "offsetY"], pathName);
  for (const key of ["rotation", "offsetX", "offsetY"]) {
    if (transform[key] !== undefined && (typeof transform[key] !== "number" || !Number.isFinite(transform[key]))) {
      throw new Error(`${pathName}.${key}: transform value must be a finite number`);
    }
  }
  if (transform.scale !== undefined && (typeof transform.scale !== "number" || !Number.isFinite(transform.scale) || transform.scale <= 0)) {
    throw new Error(`${pathName}.scale: transform scale must be a finite number greater than zero`);
  }
}

function validateSegmentedProgress(node, pathName, subscriptions, capabilities, accounts) {
  if (!Number.isInteger(node.segments) || node.segments <= 0) throw new Error(`${pathName}.segments: segmented progress segments must be a positive integer`);
  validateBoundedValueNode(node, pathName, "segmentedProgress");
  if (node.provider !== undefined) validateProviderNode(node, pathName, subscriptions, capabilities, accounts);
}

function validateSpectrum(node, pathName) {
  if (!Array.isArray(node.values) || node.values.length === 0) throw new Error(`${pathName}.values: spectrum requires a non-empty array of values`);
  if (typeof node.maximum !== "number" || !Number.isFinite(node.maximum) || node.maximum <= 0) throw new Error(`${pathName}.maximum: spectrum maximum must be a positive finite number`);
  node.values.forEach((value, index) => {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > node.maximum) {
      throw new Error(`${pathName}.values[${index}]: spectrum value must be between zero and maximum`);
    }
  });
}

function validateBoundedValueNode(node, pathName, kind) {
  const hasProvider = typeof node.provider === "string" && node.provider.length > 0;
  const hasValue = typeof node.value === "number";
  if ((!hasProvider && !hasValue) || typeof node.maximum !== "number" || !Number.isFinite(node.maximum) || node.maximum <= 0) {
    throw new Error(`${pathName}: ${kind} nodes require a provider or value and a positive maximum`);
  }
  if (hasValue && (!Number.isFinite(node.value) || node.value < 0 || node.value > node.maximum)) {
    throw new Error(`${pathName}.value: ${kind} value must be between zero and maximum`);
  }
}

function validateSlider(node, pathName) {
  if (typeof node.minimum !== "number" || !Number.isFinite(node.minimum)) {
    throw new Error(`${pathName}.minimum: slider minimum must be a finite number`);
  }
  if (typeof node.maximum !== "number" || !Number.isFinite(node.maximum) || node.maximum <= node.minimum) {
    throw new Error(`${pathName}.maximum: slider maximum must be greater than minimum`);
  }
  if (typeof node.value !== "number" || !Number.isFinite(node.value) || node.value < node.minimum || node.value > node.maximum) {
    throw new Error(`${pathName}.value: slider value must be between minimum and maximum`);
  }
  if (node.step !== undefined && (typeof node.step !== "number" || !Number.isFinite(node.step) || node.step <= 0)) {
    throw new Error(`${pathName}.step: slider step must be a finite number greater than zero`);
  }
}

function validateCountdown(node, pathName) {
  if (typeof node.minimum !== "number" || !Number.isFinite(node.minimum) || node.minimum <= 0) {
    throw new Error(`${pathName}.minimum: countdown minimum must be a positive number of seconds`);
  }
  if (typeof node.maximum !== "number" || !Number.isFinite(node.maximum) || node.maximum <= node.minimum) {
    throw new Error(`${pathName}.maximum: countdown maximum must be greater than minimum`);
  }
  if (typeof node.value !== "number" || !Number.isFinite(node.value) || node.value < node.minimum || node.value > node.maximum) {
    throw new Error(`${pathName}.value: countdown seconds must be between minimum and maximum`);
  }
  if (typeof node.step !== "number" || !Number.isFinite(node.step) || node.step <= 0) {
    throw new Error(`${pathName}.step: countdown step must be a finite number greater than zero`);
  }
}

function validateProviderNode(node, pathName, subscriptions, capabilities, accounts) {
  if (node.provider !== undefined && !subscriptions.has(node.provider)) {
    throw new Error(`${pathName}.provider: ${node.provider} must be listed in manifest.subscribe`);
  }
  if (node.provider !== undefined && !SUPPORTED_PROVIDERS.has(node.provider)) {
    throw new Error(`${pathName}.provider: unsupported provider '${node.provider}'; use render sdk list to choose a host provider`);
  }
  if (node.provider?.startsWith("spotify.") && !accounts.has("spotify")) {
    throw new Error(`${pathName}.provider: ${node.provider} requires a spotify account requirement; add manifest.accounts and ask the user for permission`);
  }
}

function validateImageOptions(options, pathName) {
  if (options === undefined) return;
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error(`${pathName}: image options must be an object`);
  validateKeys(options, ["fit", "repeat", "position", "tint"], pathName);
  if (options.fit !== undefined && !new Set(["contain", "cover", "fill"]).has(options.fit)) throw new Error(`${pathName}.fit: image fit must be contain, cover, or fill`);
  if (options.repeat !== undefined && !new Set(["none", "x", "y", "both"]).has(options.repeat)) throw new Error(`${pathName}.repeat: image repeat must be none, x, y, or both`);
  if (options.position !== undefined && !new Set(["leading", "center", "trailing"]).has(options.position)) throw new Error(`${pathName}.position: image position must be leading, center, or trailing`);
  if (options.tint !== undefined && (typeof options.tint !== "string" || options.tint.length === 0)) throw new Error(`${pathName}.tint: image tint must be a non-empty color string`);
}

function validateAnimation(animation, pathName) {
  if (!animation || typeof animation !== "object" || Array.isArray(animation)) throw new Error(`${pathName}: animation must be an object`);
  validateKeys(animation, ["property", "from", "to", "duration", "delay", "repeat", "easing"], pathName);
  if (!new Set(["opacity", "rotation", "scale", "offsetX", "offsetY"]).has(animation.property)) throw new Error(`${pathName}.property: animation property must be opacity, rotation, scale, offsetX, or offsetY`);
  for (const key of ["from", "to"]) {
    if (typeof animation[key] !== "number" || !Number.isFinite(animation[key])) throw new Error(`${pathName}.${key}: animation values must be finite numbers`);
  }
  if (typeof animation.duration !== "number" || !Number.isFinite(animation.duration) || animation.duration <= 0) throw new Error(`${pathName}.duration: animation duration must be a finite number greater than zero`);
  if (animation.delay !== undefined && (typeof animation.delay !== "number" || !Number.isFinite(animation.delay) || animation.delay < 0)) throw new Error(`${pathName}.delay: animation delay must be a finite non-negative number`);
  if (animation.repeat !== undefined && animation.repeat !== "forever" && (!Number.isInteger(animation.repeat) || animation.repeat < 0)) throw new Error(`${pathName}.repeat: animation repeat must be a non-negative integer or forever`);
  if (animation.easing !== undefined && !new Set(["linear", "ease-in", "ease-out", "ease-in-out"]).has(animation.easing)) throw new Error(`${pathName}.easing: animation easing must be linear, ease-in, ease-out, or ease-in-out`);
  if (animation.property === "opacity") {
    for (const key of ["from", "to"]) if (animation[key] < 0 || animation[key] > 1) throw new Error(`${pathName}.${key}: opacity animation values must be between zero and one`);
  }
  if (animation.property === "scale") {
    for (const key of ["from", "to"]) if (animation[key] <= 0) throw new Error(`${pathName}.${key}: scale animation values must be greater than zero`);
  }
}

function validateAction(action, pathName, accounts) {
  if (!action || typeof action !== "object" || !["invoke", "set"].includes(action.type)) {
    throw new Error(`${pathName}: action type must be invoke or set`);
  }
  if (typeof action.name !== "string" || action.name.length === 0) {
    throw new Error(`${pathName}.name: action name must be non-empty`);
  }
  if (!SUPPORTED_ACTIONS.has(action.name)) {
    throw new Error(`${pathName}.name: unsupported action '${action.name}'; use render sdk describe WidgetActionName`);
  }
  const actionConnector = connectorForName(action.name);
  if (actionConnector && !accounts.has(actionConnector)) {
    throw new Error(`${pathName}.name: ${action.name} requires a ${actionConnector} account requirement; add manifest.accounts and ask the user for permission`);
  }
  if (actionConnector === "reminders" && !accounts.get(actionConnector).has("reminders.write")) {
    throw new Error(`${pathName}.name: ${action.name} requires the reminders.write scope; add it to manifest.accounts and ask the user for permission`);
  }
  if (action.name === "spotify.set-volume") {
    if (action.type !== "set" || typeof action.value !== "number" || !Number.isInteger(action.value) || action.value < 0 || action.value > 100) {
      throw new Error(`${pathName}: spotify.set-volume requires an integer set value between 0 and 100`);
    }
  } else if (action.name.startsWith("reminders.")) {
    if (action.type !== "invoke") throw new Error(`${pathName}: ${action.name} requires an invoke action`);
    validateReminderAction(action.name, action.payload, pathName);
  } else if (action.type !== "invoke") {
    throw new Error(`${pathName}: ${action.name} requires an invoke action`);
  }
  if (action.type === "invoke" && action.payload !== undefined) validateJsonValue(action.payload, `${pathName}.payload`);
  if (action.type === "set") validateJsonValue(action.value, `${pathName}.value`);
}

function connectorForName(name) {
  if (typeof name !== "string") return undefined;
  return sdk.WIDGET_PROVIDER_CONNECTORS[name] ?? sdk.WIDGET_ACTION_CONNECTORS[name];
}

function validateReminderAction(name, payload, pathName) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error(`${pathName}.payload: ${name} requires an object payload; use render sdk describe ${name}`);
  }
  const requiredString = (field) => {
    if (typeof payload[field] !== "string" || payload[field].trim() === "") {
      throw new Error(`${pathName}.payload.${field}: ${name} requires a non-empty string`);
    }
  };
  if (name === "reminders.create") requiredString("title");
  if (["reminders.update", "reminders.complete", "reminders.delete"].includes(name)) requiredString("id");
  if (name === "reminders.update" && payload.completed !== undefined && typeof payload.completed !== "boolean") {
    throw new Error(`${pathName}.payload.completed: reminders.update requires a boolean when completed is supplied`);
  }
  if (name === "reminders.complete" && payload.completed !== undefined && typeof payload.completed !== "boolean") {
    throw new Error(`${pathName}.payload.completed: reminders.complete requires a boolean when completed is supplied`);
  }
  for (const field of ["listName", "dueDate", "title"]) {
    if (payload[field] !== undefined && typeof payload[field] !== "string") {
      throw new Error(`${pathName}.payload.${field}: ${name} requires a string when supplied`);
    }
  }
  for (const field of ["dueDate"]) {
    if (payload[field] !== undefined && (typeof payload[field] !== "string" || !Number.isFinite(Date.parse(payload[field])))) {
      throw new Error(`${pathName}.payload.${field}: ${name} requires a valid ISO date string when supplied`);
    }
  }
}

function validateListItems(items, pathName) {
  const ids = new Set();
  items.forEach((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`${pathName}[${index}]: list item must be an object`);
    if (typeof item.id !== "string" || item.id.trim() === "") throw new Error(`${pathName}[${index}].id: list item id must be non-empty`);
    if (ids.has(item.id)) throw new Error(`${pathName}[${index}].id: list item ids must be unique`);
    ids.add(item.id);
    if (typeof item.title !== "string" || item.title.trim() === "") throw new Error(`${pathName}[${index}].title: list item title must be non-empty`);
    if (item.subtitle !== undefined && typeof item.subtitle !== "string") throw new Error(`${pathName}[${index}].subtitle: list item subtitle must be a string`);
    if (item.completed !== undefined && typeof item.completed !== "boolean") throw new Error(`${pathName}[${index}].completed: list item completion must be boolean`);
  });
}

function validateJsonValue(value, pathName) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (Number.isFinite(value)) return;
    throw new Error(`${pathName}: JSON numbers must be finite`);
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => validateJsonValue(item, `${pathName}[${index}]`));
    return;
  }
  if (typeof value === "object") {
    Object.entries(value).forEach(([key, item]) => validateJsonValue(item, `${pathName}.${key}`));
    return;
  }
  throw new Error(`${pathName}: action values must be JSON-compatible`);
}

function validateStyle(style, pathName) {
  if (style === undefined) return;
  if (!style || typeof style !== "object" || Array.isArray(style)) throw new Error(`${pathName}: style must be an object`);
  const allowed = new Set([
    "width", "height", "minWidth", "maxWidth", "minHeight", "maxHeight", "aspectRatio",
    "color", "backgroundColor", "opacity", "padding", "margin", "gap",
    "alignItems", "justifyContent", "alignSelf", "flexGrow", "flexShrink", "flexBasis", "flexWrap",
    "radius", "border", "shadow", "shadows", "font", "overflow", "interaction", "material", "role", "density", "tokens"
  ]);
  for (const key of Object.keys(style)) if (!allowed.has(key)) throw new Error(`${pathName}.${key}: unknown style property`);
  for (const key of ["width", "height", "minWidth", "maxWidth", "minHeight", "maxHeight", "flexBasis"]) {
    validateLength(style[key], `${pathName}.${key}`);
  }
  for (const key of ["opacity", "gap", "aspectRatio", "flexGrow", "flexShrink"]) {
    if (style[key] !== undefined && (typeof style[key] !== "number" || !Number.isFinite(style[key]) || style[key] < 0 || (key === "opacity" && style[key] > 1))) {
      throw new Error(`${pathName}.${key}: must be a valid non-negative number${key === "opacity" ? " between zero and one" : ""}`);
    }
  }
  if (style.aspectRatio !== undefined && style.aspectRatio <= 0) throw new Error(`${pathName}.aspectRatio: must be greater than zero`);
  for (const key of ["color", "backgroundColor"]) if (style[key] !== undefined && typeof style[key] !== "string") throw new Error(`${pathName}.${key}: color must be a string`);
  const alignments = new Set(["leading", "center", "trailing", "top", "bottom", "fill", "space-between"]);
  for (const key of ["alignItems", "justifyContent", "alignSelf"]) if (style[key] !== undefined && !alignments.has(style[key])) throw new Error(`${pathName}.${key}: unsupported alignment`);
  if (style.flexWrap !== undefined && !new Set(["nowrap", "wrap"]).has(style.flexWrap)) throw new Error(`${pathName}.flexWrap: must be nowrap or wrap`);
  if (style.overflow !== undefined && !new Set(["visible", "hidden", "clip"]).has(style.overflow)) throw new Error(`${pathName}.overflow: must be visible, hidden, or clip`);
  validateSpacing(style.padding, `${pathName}.padding`);
  validateSpacing(style.margin, `${pathName}.margin`, { allowNegative: true });
  validateRadius(style.radius, `${pathName}.radius`);
  if (style.border !== undefined) {
    if (!style.border || typeof style.border !== "object" || Array.isArray(style.border)) throw new Error(`${pathName}.border: border must be an object`);
    validateObjectKeys(style.border, ["color", "width", "radius"], `${pathName}.border`);
    for (const key of ["width", "radius"]) if (style.border[key] !== undefined && (typeof style.border[key] !== "number" || !Number.isFinite(style.border[key]) || style.border[key] < 0)) throw new Error(`${pathName}.border.${key}: must be non-negative`);
    if (style.border.color !== undefined && typeof style.border.color !== "string") throw new Error(`${pathName}.border.color: color must be a string`);
  }
  validateShadow(style.shadow, `${pathName}.shadow`);
  if (style.shadows !== undefined) {
    if (!Array.isArray(style.shadows)) throw new Error(`${pathName}.shadows: shadows must be an array`);
    style.shadows.forEach((shadow, index) => validateShadow(shadow, `${pathName}.shadows[${index}]`));
  }
  if (style.font !== undefined) {
    if (!style.font || typeof style.font !== "object" || Array.isArray(style.font)) throw new Error(`${pathName}.font: font must be an object`);
    validateObjectKeys(style.font, ["family", "size", "weight", "monospace", "leading", "tracking", "alignment", "lineLimit", "tabularNumbers", "truncation"], `${pathName}.font`);
    if (style.font.size !== undefined && (typeof style.font.size !== "number" || style.font.size <= 0)) throw new Error(`${pathName}.font.size: must be greater than zero`);
    if (style.font.leading !== undefined && (typeof style.font.leading !== "number" || !Number.isFinite(style.font.leading) || style.font.leading <= 0)) throw new Error(`${pathName}.font.leading: must be a finite number greater than zero`);
    if (style.font.tracking !== undefined && (typeof style.font.tracking !== "number" || !Number.isFinite(style.font.tracking))) throw new Error(`${pathName}.font.tracking: must be a finite number`);
    if (style.font.lineLimit !== undefined && (!Number.isInteger(style.font.lineLimit) || style.font.lineLimit <= 0)) throw new Error(`${pathName}.font.lineLimit: must be a positive integer`);
    if (style.font.weight !== undefined && !new Set(["regular", "medium", "semibold", "bold"]).has(style.font.weight)) throw new Error(`${pathName}.font.weight: unsupported font weight`);
    if (style.font.alignment !== undefined && !new Set(["leading", "center", "trailing", "justified"]).has(style.font.alignment)) throw new Error(`${pathName}.font.alignment: unsupported text alignment`);
    if (style.font.truncation !== undefined && !new Set(["head", "middle", "tail", "clip"]).has(style.font.truncation)) throw new Error(`${pathName}.font.truncation: unsupported truncation mode`);
    if (style.font.family !== undefined && typeof style.font.family !== "string") throw new Error(`${pathName}.font.family: family must be a string`);
    if (style.font.monospace !== undefined && typeof style.font.monospace !== "boolean") throw new Error(`${pathName}.font.monospace: must be boolean`);
    if (style.font.tabularNumbers !== undefined && typeof style.font.tabularNumbers !== "boolean") throw new Error(`${pathName}.font.tabularNumbers: must be boolean`);
  }
  validateInteraction(style.interaction, `${pathName}.interaction`);
  if (style.material !== undefined && !new Set(["solid", "thin", "thick"]).has(style.material)) throw new Error(`${pathName}.material: unsupported material`);
  if (style.role !== undefined && !new Set(["surface", "panel", "control", "status", "media"]).has(style.role)) throw new Error(`${pathName}.role: unsupported semantic role`);
  if (style.density !== undefined && !new Set(["compact", "comfortable"]).has(style.density)) throw new Error(`${pathName}.density: unsupported density`);
  if (style.tokens !== undefined && (!Array.isArray(style.tokens) || style.tokens.some((token) => !new Set(["surface", "surface.elevated", "surface.panel", "surface.control", "surface.status", "text.primary", "text.secondary", "text.tertiary", "border.subtle", "accent", "accent.muted", "danger", "success", "mono"]).has(token)))) throw new Error(`${pathName}.tokens: contains an unsupported style token`);
}

function validateInteraction(value, pathName) {
  if (value === undefined) return;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${pathName}: interaction must be an object`);
  validateObjectKeys(value, ["cursor", "hover", "pressed", "focus", "disabled"], pathName);
  const cursors = new Set(["default", "pointer", "text", "crosshair", "move", "not-allowed"]);
  if (value.cursor !== undefined && !cursors.has(value.cursor)) {
    throw new Error(`${pathName}.cursor: cursor must be default, pointer, text, crosshair, move, or not-allowed`);
  }
  for (const state of ["hover", "pressed", "focus", "disabled"]) {
    validateInteractionAppearance(value[state], `${pathName}.${state}`);
  }
}

function validateInteractionAppearance(value, pathName) {
  if (value === undefined) return;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${pathName}: interaction appearance must be an object`);
  validateObjectKeys(value, ["color", "backgroundColor", "opacity", "borderColor", "shadow", "scale"], pathName);
  for (const key of ["color", "backgroundColor", "borderColor"]) {
    if (value[key] !== undefined && (typeof value[key] !== "string" || value[key].length === 0)) {
      throw new Error(`${pathName}.${key}: color must be a non-empty string`);
    }
  }
  if (value.opacity !== undefined && (typeof value.opacity !== "number" || !Number.isFinite(value.opacity) || value.opacity < 0 || value.opacity > 1)) {
    throw new Error(`${pathName}.opacity: must be a finite number between zero and one`);
  }
  if (value.scale !== undefined && (typeof value.scale !== "number" || !Number.isFinite(value.scale) || value.scale <= 0)) {
    throw new Error(`${pathName}.scale: must be a finite number greater than zero`);
  }
  validateShadow(value.shadow, `${pathName}.shadow`);
}

function validateObjectKeys(value, allowed, pathName) {
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw new Error(`${pathName}.${key}: unknown style property`);
}

function validateKeys(value, allowed, pathName) {
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw new Error(`${pathName}.${key}: unknown property`);
}

function validateSpacing(value, pathName, { allowNegative = false } = {}) {
  if (value === undefined) return;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || (!allowNegative && value < 0)) throw new Error(`${pathName}: spacing must be ${allowNegative ? "finite" : "non-negative"}`);
    return;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${pathName}: spacing must be a number or insets`);
  validateObjectKeys(value, ["horizontal", "vertical", "top", "right", "bottom", "left"], pathName);
  for (const key of ["horizontal", "vertical", "top", "right", "bottom", "left"]) if (value[key] !== undefined && (typeof value[key] !== "number" || !Number.isFinite(value[key]) || (!allowNegative && value[key] < 0))) throw new Error(`${pathName}.${key}: spacing must be ${allowNegative ? "finite" : "non-negative"}`);
}

function validateLength(value, pathName) {
  if (value === undefined) return;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value <= 0) throw new Error(`${pathName}: length must be greater than zero`);
    return;
  }
  if (value === "fill" || value === "fit" || value === "auto") return;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${pathName}: length must be a number, fill, fit, auto, percent, or fraction`);
  validateObjectKeys(value, ["unit", "value"], pathName);
  if (value.unit !== "percent" && value.unit !== "fraction") throw new Error(`${pathName}.unit: length unit must be percent or fraction`);
  if (typeof value.value !== "number" || !Number.isFinite(value.value) || value.value <= 0) throw new Error(`${pathName}.value: relative length must be greater than zero`);
  if (value.unit === "percent" && value.value > 100) throw new Error(`${pathName}.value: percentage length must be at most 100`);
}

function validateRadius(value, pathName) {
  if (value === undefined) return;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0) throw new Error(`${pathName}: radius must be non-negative`);
    return;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${pathName}: radius must be a number or corner radii`);
  validateObjectKeys(value, ["topLeft", "topRight", "bottomRight", "bottomLeft"], pathName);
  for (const key of ["topLeft", "topRight", "bottomRight", "bottomLeft"]) if (value[key] !== undefined && (typeof value[key] !== "number" || !Number.isFinite(value[key]) || value[key] < 0)) throw new Error(`${pathName}.${key}: radius must be non-negative`);
}

function validateShadow(value, pathName) {
  if (value === undefined) return;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${pathName}: shadow must be an object`);
  validateObjectKeys(value, ["color", "radius", "x", "y", "opacity", "kind"], pathName);
  for (const key of ["radius", "x", "y"]) if (value[key] !== undefined && (typeof value[key] !== "number" || !Number.isFinite(value[key]))) throw new Error(`${pathName}.${key}: must be a finite number`);
  if (value.radius !== undefined && value.radius < 0) throw new Error(`${pathName}.radius: must be non-negative`);
  if (value.opacity !== undefined && (typeof value.opacity !== "number" || value.opacity < 0 || value.opacity > 1)) throw new Error(`${pathName}.opacity: must be between zero and one`);
  if (value.color !== undefined && typeof value.color !== "string") throw new Error(`${pathName}.color: color must be a string`);
  if (value.kind !== undefined && !new Set(["outset", "inset", "text"]).has(value.kind)) throw new Error(`${pathName}.kind: must be outset, inset, or text`);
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
