import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { readLifecycleReceipts } from "../src/lifecycle.mjs";
import { prepareRun, rollbackWorkspace, runWorkspace } from "../src/runtime.mjs";
import { initWorkspace, promoteSnapshot, recordFailure } from "../src/workspace.mjs";

test("lifecycle receipts explain promotion and quarantine while preserving last-known-good", () => {
  const workspace = mkdtempSync(path.join(os.tmpdir(), "render-lifecycle-"));
  try {
    initWorkspace(workspace, "request-init");
    prepareRun(workspace, "request-check");
    const promoted = promoteSnapshot(workspace, "request-promote");
    const failed = recordFailure(workspace, [{ code: "invalid-widget-source", path: "widget.tsx", message: "candidate failed" }], "request-failed");
    const receipts = readLifecycleReceipts(workspace);

    assert.equal(promoted.state.lifecycleState, "candidate");
    assert.equal(failed.lifecycleState, "quarantined");
    assert.equal(failed.lastKnownGoodVersion, promoted.version);
    assert.deepEqual(receipts.map((receipt) => receipt.event), [
      "workspace.created",
      "snapshot.promoted",
      "candidate.failed"
    ]);
    assert.equal(receipts.at(-1).from, "candidate");
    assert.equal(receipts.at(-1).to, "quarantined");
    assert.equal(receipts.at(-1).requestId, "request-failed");
    assert.equal(receipts.at(-1).lastKnownGoodVersion, promoted.version);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

test("run and rollback publish lifecycle receipts in transition order", () => {
  const workspace = mkdtempSync(path.join(os.tmpdir(), "render-lifecycle-runtime-"));
  try {
    initWorkspace(workspace, "request-init");
    const first = runWorkspace(workspace, "request-first", { hostPath: "/bin/echo" });
    const widgetPath = path.join(workspace, "widget.tsx");
    writeFileSync(
      widgetPath,
      readFileSync(widgetPath, "utf8").replace('Text("CPU")', 'Text("Load")')
    );
    const second = runWorkspace(workspace, "request-second", { hostPath: "/bin/echo" });
    const rolledBack = rollbackWorkspace(
      workspace,
      first.activeVersion,
      "request-rollback",
      { hostPath: "/bin/echo", supervised: false }
    );
    const receipts = readLifecycleReceipts(workspace);

    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    assert.equal(rolledBack.ok, true);
    assert.equal(rolledBack.version, first.activeVersion);
    assert.deepEqual(receipts.map((receipt) => receipt.event), [
      "workspace.created",
      "snapshot.promoted",
      "host.started",
      "snapshot.promoted",
      "host.started",
      "snapshot.restored",
      "rollback.started"
    ]);
    assert.deepEqual(receipts.map((receipt) => [receipt.from, receipt.to]), [
      [null, "stopped"],
      ["stopped", "candidate"],
      ["candidate", "running"],
      ["running", "candidate"],
      ["candidate", "running"],
      ["running", "recovering"],
      ["recovering", "running"]
    ]);
    assert.equal(receipts.at(-1).activeVersion, first.activeVersion);
    assert.equal(receipts.at(-1).lastKnownGoodVersion, first.activeVersion);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});
