import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

export const LIFECYCLE_RECEIPT_VERSION = 1;
export const LIFECYCLE_STATES = Object.freeze([
  "stopped",
  "candidate",
  "starting",
  "running",
  "recovering",
  "quarantined"
]);

const ALLOWED_TRANSITIONS = new Map([
  [null, new Set(["stopped", "quarantined"])],
  ["stopped", new Set(LIFECYCLE_STATES)],
  ["candidate", new Set(["candidate", "starting", "running", "recovering", "quarantined", "stopped"])],
  ["starting", new Set(["starting", "running", "recovering", "quarantined", "stopped"])],
  ["running", new Set(["candidate", "starting", "running", "recovering", "quarantined", "stopped"])],
  ["recovering", new Set(["candidate", "starting", "running", "recovering", "quarantined", "stopped"])],
  ["quarantined", new Set(["candidate", "starting", "running", "recovering", "quarantined", "stopped"])]
]);

export function applyLifecycleEvent(workspace, event) {
  const root = path.resolve(workspace);
  const metadataPath = path.join(root, ".render", "metadata.json");
  const previous = readExistingState(metadataPath);
  const normalizedEvent = event?.event === "workspace.created" && !event.widgetId
    ? { ...event, widgetId: randomUUID() }
    : event;
  const at = new Date().toISOString();
  const transition = transitionLifecycleState(previous, normalizedEvent, { workspace: root, at });
  return persistLifecycleState(root, transition.state, {
    requestId: normalizedEvent.requestId,
    event: normalizedEvent.event,
    reason: transition.reason,
    to: transition.to,
    diagnostics: transition.diagnostics,
    at
  });
}

export function persistLifecycleState(workspace, nextState, transition = {}) {
  const root = path.resolve(workspace);
  const renderRoot = path.join(root, ".render");
  const metadataPath = path.join(renderRoot, "metadata.json");
  const receiptPath = path.join(renderRoot, "logs", "lifecycle.jsonl");
  const previous = readExistingState(metadataPath);
  const from = previous?.lifecycleState ?? inferLifecycleState(previous);
  const to = transition.to ?? nextState.lifecycleState ?? inferLifecycleState(nextState);
  assertTransition(from, to);

  const transitionedAt = transition.at ?? new Date().toISOString();
  const state = {
    ...nextState,
    lifecycleState: to,
    lastTransitionAt: transitionedAt,
    lifecycleReceiptPath: receiptPath
  };

  mkdirSync(path.dirname(metadataPath), { recursive: true });
  mkdirSync(path.dirname(receiptPath), { recursive: true });
  writeAtomically(metadataPath, `${JSON.stringify(state, null, 2)}\n`);
  appendFileSync(receiptPath, `${JSON.stringify({
    receiptVersion: LIFECYCLE_RECEIPT_VERSION,
    receiptId: randomUUID(),
    at: transitionedAt,
    workspace: root,
    widgetId: state.widgetId ?? null,
    requestId: transition.requestId ?? null,
    event: transition.event ?? "state.updated",
    from,
    to,
    reason: transition.reason ?? "lifecycle state updated",
    activeVersion: state.activeVersion ?? null,
    lastKnownGoodVersion: state.lastKnownGoodVersion ?? null,
    running: state.running === true,
    processId: state.processId ?? null,
    diagnostics: transition.diagnostics ?? state.lastFailure?.diagnostics ?? []
  })}\n`, "utf8");
  return state;
}

export function readLifecycleReceipts(workspace) {
  const receiptPath = path.join(path.resolve(workspace), ".render/logs/lifecycle.jsonl");
  if (!existsSync(receiptPath)) return [];
  return readFileSync(receiptPath, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

export function assertLifecycleTransition(from, to) {
  assertTransition(from, to);
  return true;
}

function assertTransition(from, to) {
  if (!LIFECYCLE_STATES.includes(to)) {
    throw new Error(`unsupported lifecycle state '${to}'`);
  }
  if (from !== null && !LIFECYCLE_STATES.includes(from)) {
    throw new Error(`unsupported current lifecycle state '${from}'`);
  }
  if (!ALLOWED_TRANSITIONS.get(from)?.has(to)) {
    throw new Error(`invalid lifecycle transition from '${from ?? "none"}' to '${to}'`);
  }
}

function inferLifecycleState(state) {
  if (!state) return null;
  return state.lifecycleState ?? (state.running === true ? "running" : "stopped");
}

function transitionLifecycleState(previous, event, context) {
  if (!event || typeof event !== "object" || Array.isArray(event)) {
    throw new Error("lifecycle event must be an object");
  }
  const from = inferLifecycleState(previous);

  if (event.event === "workspace.created") {
    assertLifecycleEventAllowed(event.event, from, [null]);
    requireNonEmptyString(event.widgetId, "workspace.created", "widgetId");
    return {
      to: "stopped",
      reason: "workspace initialized",
      diagnostics: [],
      state: {
        schemaVersion: 1,
        widgetId: event.widgetId,
        workspace: context.workspace,
        status: "stopped",
        running: false,
        stopRequested: false,
        activeVersion: null,
        lastKnownGoodVersion: null,
        successfulVersions: [],
        processId: null,
        lastFailure: null
      }
    };
  }

  if (event.event === "snapshot.promoted") {
    assertLifecycleEventAllowed(event.event, from, LIFECYCLE_STATES);
    requireNonEmptyString(event.version, event.event, "version");
    return {
      to: "candidate",
      reason: "validated candidate snapshot was promoted",
      diagnostics: [],
      state: {
        ...previous,
        activeVersion: event.version,
        lastKnownGoodVersion: event.version,
        successfulVersions: [...(previous.successfulVersions ?? []), event.version],
        lastFailure: null
      }
    };
  }

  if (event.event === "host.started" || event.event === "rollback.started") {
    assertLifecycleEventAllowed(
      event.event,
      from,
      event.event === "rollback.started" ? ["recovering"] : ["candidate", "starting"]
    );
    if (!Number.isInteger(event.processId) || event.processId <= 0) {
      throw new Error(`${event.event} requires a positive integer processId`);
    }
    return {
      to: "running",
      reason: event.event === "rollback.started"
        ? "restored last-known-good snapshot is running"
        : event.supervised === true
          ? "native supervisor started with a validated snapshot"
          : "native host started with a validated snapshot",
      diagnostics: [],
      state: {
        ...previous,
        status: "running",
        running: true,
        stopRequested: false,
        processId: event.processId,
        workerProcessId: event.workerProcessId ?? null,
        workerStatePath: event.workerStatePath ?? null,
        hostLogPath: event.hostLogPath ?? null
      }
    };
  }

  if (event.event === "candidate.failed") {
    assertLifecycleEventAllowed(event.event, from, LIFECYCLE_STATES);
    if (!Array.isArray(event.diagnostics) || event.diagnostics.length === 0) {
      throw new Error("candidate.failed requires at least one diagnostic");
    }
    const diagnostics = event.diagnostics;
    return {
      to: "quarantined",
      reason: "candidate validation or runtime failed",
      diagnostics,
      state: {
        ...previous,
        lastFailure: { at: context.at, diagnostics }
      }
    };
  }

  if (event.event === "snapshot.restored") {
    assertLifecycleEventAllowed(event.event, from, LIFECYCLE_STATES);
    requireNonEmptyString(event.version, event.event, "version");
    if (!(previous.successfulVersions ?? []).includes(event.version)) {
      throw new Error(`snapshot.restored requires a successful version; '${event.version}' is not recorded`);
    }
    return {
      to: "recovering",
      reason: "last-known-good snapshot restored",
      diagnostics: [],
      state: {
        ...previous,
        activeVersion: event.version,
        lastKnownGoodVersion: event.version,
        lastFailure: null
      }
    };
  }

  if (event.event === "widget.stop.requested") {
    assertLifecycleEventAllowed(event.event, from, LIFECYCLE_STATES);
    if (event.processId !== undefined && event.processId !== previous.processId) {
      throw new Error(
        `widget.stop.requested stop intent processId ${event.processId} does not match recorded processId ${previous.processId ?? "none"}`
      );
    }
    return {
      to: "stopped",
      reason: "user requested widget stop",
      diagnostics: [],
      state: stoppedState(previous, true)
    };
  }

  if (event.event === "widget.stale.process") {
    assertLifecycleEventAllowed(event.event, from, ["candidate", "starting", "running", "recovering", "quarantined"]);
    if (previous.running !== true || !Number.isInteger(previous.processId) || previous.processId <= 0) {
      throw new Error("widget.stale.process requires a recorded running processId");
    }
    if (event.processId !== previous.processId) {
      throw new Error(
        `widget.stale.process observed processId ${event.processId ?? "none"} does not match recorded processId ${previous.processId ?? "none"}`
      );
    }
    return {
      to: "stopped",
      reason: "recorded widget process is no longer running",
      diagnostics: [],
      state: stoppedState(previous, false)
    };
  }

  throw new Error(`unsupported lifecycle event '${event.event ?? "unknown"}'`);
}

function stoppedState(previous, stopRequested) {
  return {
    ...previous,
    status: "stopped",
    running: false,
    stopRequested,
    processId: null,
    workerProcessId: null,
    workerStatePath: null
  };
}

function assertLifecycleEventAllowed(event, from, allowed) {
  if (!allowed.includes(from)) {
    throw new Error(`invalid lifecycle event '${event}' from '${from ?? "none"}'`);
  }
}

function requireNonEmptyString(value, event, field) {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${event} requires a non-empty ${field}`);
  }
}

function readExistingState(metadataPath) {
  if (!existsSync(metadataPath)) return null;
  return JSON.parse(readFileSync(metadataPath, "utf8"));
}

function writeAtomically(filePath, data) {
  const temporaryPath = `${filePath}.${randomUUID()}.tmp`;
  writeFileSync(temporaryPath, data, "utf8");
  renameSync(temporaryPath, filePath);
}
