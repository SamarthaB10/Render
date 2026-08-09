import { randomUUID } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  rmSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { compileWidgetCandidate } from "./widget-candidate.mjs";
import { CANONICAL_WIDGET_SOURCE } from "../packages/sdk/src/catalog.ts";
import { readPreferences } from "./preferences.mjs";
import { applyLifecycleEvent } from "./lifecycle.mjs";

export function initWorkspace(workspace, requestId = randomUUID()) {
  return createWorkspace(workspace, requestId, "init");
}

export function scaffoldWorkspace(workspace, requestId = randomUUID()) {
  return createWorkspace(workspace, requestId, "scaffold");
}

function createWorkspace(workspace, requestId, operation) {
  const root = path.resolve(workspace);
  const widgetPath = path.join(root, "widget.tsx");
  if (existsSync(widgetPath)) {
    throw new Error("workspace already contains widget.tsx");
  }

  const renderRoot = path.join(root, ".render");
  mkdirSync(path.join(renderRoot, "snapshots"), { recursive: true });
  mkdirSync(path.join(renderRoot, "logs"), { recursive: true });
  mkdirSync(path.join(renderRoot, "runtime"), { recursive: true });
  mkdirSync(path.join(root, "assets"), { recursive: true });
  writeFileSync(widgetPath, CANONICAL_WIDGET_SOURCE, "utf8");

  const persistedState = applyLifecycleEvent(root, {
    requestId,
    event: "workspace.created"
  });

  return { requestId, operation, workspace: root, ok: true, state: persistedState, diagnostics: [] };
}

export function promoteSnapshot(workspace, requestId = randomUUID()) {
  const root = path.resolve(workspace);
  const renderRoot = path.join(root, ".render");
  const version = `snapshot-${randomUUID()}`;
  const snapshotPath = path.join(renderRoot, "snapshots", version);
  mkdirSync(snapshotPath, { recursive: true });

  writeFileSync(path.join(snapshotPath, "widget.tsx"), readFileSync(path.join(root, "widget.tsx")), "utf8");
  writeFileSync(
    path.join(snapshotPath, "tree.json"),
    readFileSync(path.join(renderRoot, "runtime", "tree.json")),
    "utf8"
  );
  writeFileSync(
    path.join(snapshotPath, "manifest.json"),
    readFileSync(path.join(renderRoot, "runtime", "manifest.json")),
    "utf8"
  );
  copyAssets(root, snapshotPath);

  const persistedState = applyLifecycleEvent(root, {
    requestId,
    event: "snapshot.promoted",
    version
  });
  return { requestId, operation: "promote", workspace: root, ok: true, version, snapshotPath, state: persistedState, diagnostics: [] };
}

export function restoreSnapshot(workspace, version, requestId = randomUUID()) {
  const root = path.resolve(workspace);
  const snapshotPath = path.join(root, ".render", "snapshots", version);
  if (!existsSync(snapshotPath)) {
    return result(requestId, "rollback", root, false, [{
      code: "missing-snapshot",
      path: `.render/snapshots/${version}`,
      message: "snapshot version does not exist"
    }]);
  }

  const state = readState(root);
  if (!state.successfulVersions.includes(version)) {
    throw new Error(`snapshot.restored requires a successful version; '${version}' is not recorded`);
  }

  const runtimeRoot = path.join(root, ".render", "runtime");
  writeAtomically(path.join(root, "widget.tsx"), readFileSync(path.join(snapshotPath, "widget.tsx")));
  writeAtomically(path.join(runtimeRoot, "tree.json"), readFileSync(path.join(snapshotPath, "tree.json")));
  writeAtomically(path.join(runtimeRoot, "manifest.json"), readFileSync(path.join(snapshotPath, "manifest.json")));
  copyAssets(snapshotPath, root);

  const persistedState = applyLifecycleEvent(root, {
    requestId,
    event: "snapshot.restored",
    version
  });
  return { requestId, operation: "rollback", workspace: root, ok: true, version, state: persistedState, diagnostics: [] };
}

export function recordFailure(workspace, diagnostics, requestId = randomUUID()) {
  const root = path.resolve(workspace);
  if (!existsSync(path.join(root, ".render", "metadata.json"))) return null;
  return applyLifecycleEvent(root, {
    requestId,
    event: "candidate.failed",
    diagnostics
  });
}

export function checkWorkspace(workspace, requestId = randomUUID()) {
  const root = path.resolve(workspace);
  const widgetPath = path.join(root, "widget.tsx");
  if (!existsSync(widgetPath)) {
    return result(requestId, "check", root, false, [{
      code: "missing-widget",
      path: "widget.tsx",
      message: "workspace must contain widget.tsx"
    }]);
  }

  const source = readFileSync(widgetPath, "utf8");
  try {
    const candidate = compileWidgetCandidate({ source, filename: widgetPath, workspace: root });
    const checked = result(requestId, "check", root, true, []);
    Object.defineProperty(checked, "candidate", { value: candidate });
    return checked;
  } catch (error) {
    return result(requestId, "check", root, false, (error.diagnostics ?? [{
      code: error.code ?? "invalid-widget-source",
      path: "widget.tsx",
      message: error.message
    }]).map((diagnostic) => ({
      code: diagnostic.code ?? error.code ?? "invalid-widget-source",
      path: diagnostic.path ?? "widget.tsx",
      message: diagnostic.message ?? error.message
    })));
  }
}

export function statusWorkspace(workspace, requestId = randomUUID()) {
  const root = path.resolve(workspace);
  const metadataPath = path.join(root, ".render", "metadata.json");
  if (!existsSync(metadataPath)) {
    return result(requestId, "status", root, false, [{
      code: "missing-workspace",
      path: ".render/metadata.json",
      message: "run render init before inspecting status"
    }]);
  }

  try {
    consumeStopIntent(root, requestId);
    const state = readState(root);
    const workerStatePath = state.workerStatePath ?? path.join(root, ".render/runtime/worker-state.json");
    const worker = existsSync(workerStatePath)
      ? JSON.parse(readFileSync(workerStatePath, "utf8"))
      : null;
    return { requestId, operation: "status", workspace: root, ok: true, state, worker, preferences: readPreferences(root), diagnostics: [] };
  } catch (error) {
    return result(requestId, "status", root, false, [{
      code: error.code ?? "invalid-metadata",
      path: error.path ?? ".render/metadata.json",
      message: error.code ? error.message : "metadata must be valid JSON"
    }]);
  }
}

function consumeStopIntent(root, requestId) {
  const intentPath = path.join(root, ".render/runtime/stop-intent.json");
  if (!existsSync(intentPath)) return;

  let intent;
  try {
    intent = JSON.parse(readFileSync(intentPath, "utf8"));
  } catch {
    throw invalidStopIntent("stop intent must be valid JSON");
  }
  if (
    intent?.schemaVersion !== 1 ||
    intent.event !== "widget.stop.requested" ||
    typeof intent.requestedAt !== "string" ||
    !Number.isInteger(intent.processId) ||
    intent.processId <= 0
  ) {
    throw invalidStopIntent(
      "stop intent requires schemaVersion 1, event widget.stop.requested, requestedAt, and a positive processId"
    );
  }

  const state = readState(root);
  if (state.running === false && state.stopRequested === true) {
    unlinkSync(intentPath);
    return;
  }
  if (state.processId !== intent.processId) {
    unlinkSync(intentPath);
    return;
  }
  applyLifecycleEvent(root, {
    event: intent.event,
    requestId,
    processId: intent.processId
  });
  unlinkSync(intentPath);
}

function invalidStopIntent(message) {
  return Object.assign(new Error(message), {
    code: "invalid-stop-intent",
    path: ".render/runtime/stop-intent.json"
  });
}

function result(requestId, operation, workspace, ok, diagnostics) {
  return { requestId, operation, workspace, ok, diagnostics };
}

function readState(root) {
  const state = JSON.parse(readFileSync(path.join(root, ".render", "metadata.json"), "utf8"));
  return {
    successfulVersions: [],
    status: "stopped",
    stopRequested: false,
    processId: null,
    workerProcessId: null,
    lifecycleState: "stopped",
    lifecycleReceiptPath: null,
    hostLogPath: null,
    lastTransitionAt: null,
    lastFailure: null,
    ...state,
    successfulVersions: Array.isArray(state.successfulVersions) ? state.successfulVersions : []
  };
}

function writeAtomically(filePath, data) {
  const temporaryPath = `${filePath}.${randomUUID()}.tmp`;
  writeFileSync(temporaryPath, data);
  renameSync(temporaryPath, filePath);
}

function copyAssets(sourceRoot, destinationRoot) {
  const source = path.join(sourceRoot, "assets");
  const destination = path.join(destinationRoot, "assets");
  const replacement = `${destination}.${randomUUID()}.tmp`;
  const backup = `${destination}.${randomUUID()}.bak`;

  try {
    if (existsSync(source)) {
      cpSync(source, replacement, { recursive: true, force: true });
    }
    if (existsSync(destination)) renameSync(destination, backup);
    if (existsSync(replacement)) renameSync(replacement, destination);
    if (existsSync(backup)) rmSync(backup, { recursive: true, force: true });
  } catch (error) {
    if (existsSync(replacement)) rmSync(replacement, { recursive: true, force: true });
    if (!existsSync(destination) && existsSync(backup)) renameSync(backup, destination);
    throw error;
  }
}
