import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { applyLifecycleEvent, readLifecycleReceipts } from "../src/lifecycle.mjs";

function withWorkspace(run) {
  const workspace = mkdtempSync(path.join(os.tmpdir(), "render-lifecycle-policy-"));
  try {
    return run(workspace);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
}

test("workspace creation derives stopped compatibility state and its receipt", () => {
  withWorkspace((workspace) => {
    const state = applyLifecycleEvent(workspace, {
      event: "workspace.created",
      requestId: "request-create",
      widgetId: "widget-1"
    });
    const persisted = JSON.parse(readFileSync(path.join(workspace, ".render/metadata.json"), "utf8"));
    const receipts = readLifecycleReceipts(workspace);

    assert.deepEqual(persisted, state);
    assert.equal(state.lifecycleState, "stopped");
    assert.equal(state.status, "stopped");
    assert.equal(state.running, false);
    assert.equal(state.stopRequested, false);
    assert.equal(state.widgetId, "widget-1");
    assert.equal(state.activeVersion, null);
    assert.equal(state.lastKnownGoodVersion, null);
    assert.deepEqual(state.successfulVersions, []);
    assert.equal(receipts[0].receiptVersion, 1);
    assert.match(receipts[0].receiptId, /^[0-9a-f-]+$/);
    assert.equal(receipts[0].at, state.lastTransitionAt);
    assert.equal(receipts[0].workspace, workspace);
    assert.equal(receipts[0].widgetId, "widget-1");
    assert.equal(receipts[0].requestId, "request-create");
    assert.deepEqual(receipts.map(({ event, from, to, reason }) => ({ event, from, to, reason })), [{
      event: "workspace.created",
      from: null,
      to: "stopped",
      reason: "workspace initialized"
    }]);
  });
});

test("validated promotion and host start derive version and process identity", () => {
  withWorkspace((workspace) => {
    applyLifecycleEvent(workspace, {
      event: "workspace.created",
      requestId: "request-create",
      widgetId: "widget-1"
    });
    const candidate = applyLifecycleEvent(workspace, {
      event: "snapshot.promoted",
      requestId: "request-promote",
      version: "snapshot-1"
    });
    const running = applyLifecycleEvent(workspace, {
      event: "host.started",
      requestId: "request-start",
      supervised: true,
      processId: 4321,
      workerProcessId: 4322,
      workerStatePath: path.join(workspace, ".render/runtime/worker-state.json"),
      hostLogPath: path.join(workspace, ".render/logs/host.log")
    });

    assert.equal(candidate.lifecycleState, "candidate");
    assert.equal(candidate.activeVersion, "snapshot-1");
    assert.equal(candidate.lastKnownGoodVersion, "snapshot-1");
    assert.deepEqual(candidate.successfulVersions, ["snapshot-1"]);
    assert.equal(running.lifecycleState, "running");
    assert.equal(running.status, "running");
    assert.equal(running.running, true);
    assert.equal(running.stopRequested, false);
    assert.equal(running.processId, 4321);
    assert.equal(running.workerProcessId, 4322);
    assert.equal(running.workerStatePath, path.join(workspace, ".render/runtime/worker-state.json"));
    assert.equal(running.hostLogPath, path.join(workspace, ".render/logs/host.log"));
    const receipts = readLifecycleReceipts(workspace);
    assert.deepEqual(receipts.map((receipt) => receipt.event), [
      "workspace.created",
      "snapshot.promoted",
      "host.started"
    ]);
    assert.equal(receipts.at(-1).reason, "native supervisor started with a validated snapshot");
  });
});

test("host start is rejected before a candidate is promoted", () => {
  withWorkspace((workspace) => {
    const stopped = applyLifecycleEvent(workspace, {
      event: "workspace.created",
      requestId: "request-create",
      widgetId: "widget-1"
    });

    assert.throws(
      () => applyLifecycleEvent(workspace, {
        event: "host.started",
        requestId: "request-start",
        processId: 4321
      }),
      /invalid lifecycle event 'host\.started' from 'stopped'/
    );
    assert.deepEqual(
      JSON.parse(readFileSync(path.join(workspace, ".render/metadata.json"), "utf8")),
      stopped
    );
    assert.equal(readLifecycleReceipts(workspace).length, 1);
  });
});

test("candidate failure preserves the running last-known-good and records diagnostics", () => {
  withWorkspace((workspace) => {
    applyLifecycleEvent(workspace, { event: "workspace.created", widgetId: "widget-1" });
    applyLifecycleEvent(workspace, { event: "snapshot.promoted", version: "snapshot-1" });
    applyLifecycleEvent(workspace, { event: "host.started", processId: 4321 });
    const diagnostics = [{
      code: "invalid-widget-source",
      path: "widget.tsx:4",
      message: "candidate failed"
    }];

    const failed = applyLifecycleEvent(workspace, {
      event: "candidate.failed",
      requestId: "request-failed",
      diagnostics
    });
    const receipt = readLifecycleReceipts(workspace).at(-1);

    assert.equal(failed.lifecycleState, "quarantined");
    assert.equal(failed.status, "running");
    assert.equal(failed.running, true);
    assert.equal(failed.processId, 4321);
    assert.equal(failed.activeVersion, "snapshot-1");
    assert.equal(failed.lastKnownGoodVersion, "snapshot-1");
    assert.deepEqual(failed.lastFailure.diagnostics, diagnostics);
    assert.equal(failed.lastFailure.at, failed.lastTransitionAt);
    assert.equal(receipt.requestId, "request-failed");
    assert.equal(receipt.reason, "candidate validation or runtime failed");
    assert.equal(receipt.activeVersion, "snapshot-1");
    assert.equal(receipt.lastKnownGoodVersion, "snapshot-1");
    assert.deepEqual(receipt.diagnostics, diagnostics);
  });
});

test("candidate failure requires actionable diagnostics", () => {
  withWorkspace((workspace) => {
    const stopped = applyLifecycleEvent(workspace, {
      event: "workspace.created",
      widgetId: "widget-1"
    });

    assert.throws(
      () => applyLifecycleEvent(workspace, { event: "candidate.failed", diagnostics: [] }),
      /candidate\.failed requires at least one diagnostic/
    );
    assert.deepEqual(
      JSON.parse(readFileSync(path.join(workspace, ".render/metadata.json"), "utf8")),
      stopped
    );
    assert.equal(readLifecycleReceipts(workspace).length, 1);
  });
});

test("rollback restoration derives recovering state from the chosen successful version", () => {
  withWorkspace((workspace) => {
    applyLifecycleEvent(workspace, { event: "workspace.created", widgetId: "widget-1" });
    applyLifecycleEvent(workspace, { event: "snapshot.promoted", version: "snapshot-1" });
    applyLifecycleEvent(workspace, { event: "host.started", processId: 4321 });
    applyLifecycleEvent(workspace, { event: "snapshot.promoted", version: "snapshot-2" });
    applyLifecycleEvent(workspace, {
      event: "candidate.failed",
      diagnostics: [{ code: "invalid-widget-source", path: "widget.tsx", message: "failed" }]
    });

    const restored = applyLifecycleEvent(workspace, {
      event: "snapshot.restored",
      requestId: "request-rollback",
      version: "snapshot-1"
    });
    const receipt = readLifecycleReceipts(workspace).at(-1);

    assert.equal(restored.lifecycleState, "recovering");
    assert.equal(restored.activeVersion, "snapshot-1");
    assert.equal(restored.lastKnownGoodVersion, "snapshot-1");
    assert.deepEqual(restored.successfulVersions, ["snapshot-1", "snapshot-2"]);
    assert.equal(restored.lastFailure, null);
    assert.equal(receipt.event, "snapshot.restored");
    assert.equal(receipt.from, "quarantined");
    assert.equal(receipt.to, "recovering");
    assert.equal(receipt.reason, "last-known-good snapshot restored");
  });
});

test("intentional stop clears process identity and preserves the active version", () => {
  withWorkspace((workspace) => {
    applyLifecycleEvent(workspace, { event: "workspace.created", widgetId: "widget-1" });
    applyLifecycleEvent(workspace, { event: "snapshot.promoted", version: "snapshot-1" });
    applyLifecycleEvent(workspace, {
      event: "host.started",
      processId: 4321,
      workerProcessId: 4322,
      workerStatePath: "/tmp/worker-state.json",
      hostLogPath: "/tmp/host.log"
    });

    assert.throws(
      () => applyLifecycleEvent(workspace, {
        event: "widget.stop.requested",
        processId: 9999
      }),
      /stop intent processId 9999 does not match recorded processId 4321/
    );
    const stopped = applyLifecycleEvent(workspace, {
      event: "widget.stop.requested",
      requestId: "request-stop",
      processId: 4321
    });
    const receipt = readLifecycleReceipts(workspace).at(-1);

    assert.equal(stopped.lifecycleState, "stopped");
    assert.equal(stopped.status, "stopped");
    assert.equal(stopped.running, false);
    assert.equal(stopped.stopRequested, true);
    assert.equal(stopped.processId, null);
    assert.equal(stopped.workerProcessId, null);
    assert.equal(stopped.workerStatePath, null);
    assert.equal(stopped.activeVersion, "snapshot-1");
    assert.equal(stopped.lastKnownGoodVersion, "snapshot-1");
    assert.equal(receipt.event, "widget.stop.requested");
    assert.equal(receipt.reason, "user requested widget stop");
    assert.equal(receipt.running, false);
    assert.equal(receipt.processId, null);
  });
});

test("stale process observation only clears the process identity it observed", () => {
  withWorkspace((workspace) => {
    applyLifecycleEvent(workspace, { event: "workspace.created", widgetId: "widget-1" });
    applyLifecycleEvent(workspace, { event: "snapshot.promoted", version: "snapshot-1" });
    applyLifecycleEvent(workspace, { event: "host.started", processId: 4321, workerProcessId: 4322 });

    assert.throws(
      () => applyLifecycleEvent(workspace, { event: "widget.stale.process", processId: 9999 }),
      /observed processId 9999 does not match recorded processId 4321/
    );
    const stopped = applyLifecycleEvent(workspace, {
      event: "widget.stale.process",
      requestId: "request-status",
      processId: 4321
    });
    const receipt = readLifecycleReceipts(workspace).at(-1);

    assert.equal(stopped.lifecycleState, "stopped");
    assert.equal(stopped.status, "stopped");
    assert.equal(stopped.running, false);
    assert.equal(stopped.stopRequested, false);
    assert.equal(stopped.processId, null);
    assert.equal(stopped.workerProcessId, null);
    assert.equal(receipt.event, "widget.stale.process");
    assert.equal(receipt.reason, "recorded widget process is no longer running");
    assert.equal(readLifecycleReceipts(workspace).length, 4);
  });
});

test("stale process observation requires a recorded running process", () => {
  withWorkspace((workspace) => {
    applyLifecycleEvent(workspace, { event: "workspace.created", widgetId: "widget-1" });
    const candidate = applyLifecycleEvent(workspace, {
      event: "snapshot.promoted",
      version: "snapshot-1"
    });

    assert.throws(
      () => applyLifecycleEvent(workspace, { event: "widget.stale.process" }),
      /widget\.stale\.process requires a recorded running processId/
    );
    assert.deepEqual(
      JSON.parse(readFileSync(path.join(workspace, ".render/metadata.json"), "utf8")),
      candidate
    );
    assert.equal(readLifecycleReceipts(workspace).length, 2);
  });
});

test("rollback host start retains its existing receipt event name", () => {
  withWorkspace((workspace) => {
    applyLifecycleEvent(workspace, { event: "workspace.created", widgetId: "widget-1" });
    applyLifecycleEvent(workspace, { event: "snapshot.promoted", version: "snapshot-1" });
    applyLifecycleEvent(workspace, { event: "snapshot.restored", version: "snapshot-1" });

    const running = applyLifecycleEvent(workspace, {
      event: "rollback.started",
      requestId: "request-rollback",
      processId: 4321,
      hostLogPath: "/tmp/rollback.log"
    });
    const receipt = readLifecycleReceipts(workspace).at(-1);

    assert.equal(running.lifecycleState, "running");
    assert.equal(running.processId, 4321);
    assert.equal(receipt.event, "rollback.started");
    assert.equal(receipt.from, "recovering");
    assert.equal(receipt.to, "running");
    assert.equal(receipt.reason, "restored last-known-good snapshot is running");
  });
});
