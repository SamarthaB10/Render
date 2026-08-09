import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  checkWorkspace,
  initWorkspace,
  restoreSnapshot,
  scaffoldWorkspace,
  statusWorkspace
} from "../src/workspace.mjs";
import { extractManifest } from "../src/manifest.mjs";
import { readLifecycleReceipts } from "../src/lifecycle.mjs";
import { moveWorkspace, runWorkspace } from "../src/runtime.mjs";

test("init creates an isolated workspace that check and status can inspect", () => {
  const workspace = mkdtempSync(path.join(os.tmpdir(), "render-workspace-"));
  try {
    const initialized = initWorkspace(workspace, "request-init");
    const checked = checkWorkspace(workspace, "request-check");
    const status = statusWorkspace(workspace, "request-status");

    assert.equal(initialized.ok, true);
    assert.equal(checked.ok, true);
    assert.equal(status.state.running, false);
    assert.equal(status.state.activeVersion, null);
    assert.equal(status.state.lastKnownGoodVersion, null);
    assert.equal(existsSync(path.join(workspace, "widget.tsx")), true);
    assert.equal(existsSync(path.join(workspace, ".render", "metadata.json")), true);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

test("scaffold creates the canonical SDK widget for an agent", () => {
  const workspace = mkdtempSync(path.join(os.tmpdir(), "render-scaffold-"));
  try {
    const scaffolded = scaffoldWorkspace(workspace, "request-scaffold");
    const source = readWidget(workspace);

    assert.equal(scaffolded.ok, true);
    assert.equal(scaffolded.operation, "scaffold");
    assert.match(source, /from "@render\/sdk"/);
    assert.equal(checkWorkspace(workspace).ok, true);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

test("check rejects imports outside the SDK boundary", () => {
  const workspace = mkdtempSync(path.join(os.tmpdir(), "render-workspace-"));
  try {
    initWorkspace(workspace, "request-init");
    const widgetPath = path.join(workspace, "widget.tsx");
    const source = `import fs from "node:fs";\n${readWidget(workspace)}`;
    writeFileSync(widgetPath, source);

    const result = checkWorkspace(workspace, "request-check");
    assert.equal(result.ok, false);
    assert.deepEqual(result.diagnostics[0], {
      code: "unsupported-import",
      path: "widget.tsx:1",
      message: "imports must come from @render/sdk"
    });
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

test("check rejects unsupported action names with an agent-readable diagnostic", () => {
  const workspace = mkdtempSync(path.join(os.tmpdir(), "render-workspace-"));
  try {
    initWorkspace(workspace, "request-init");
    writeFileSync(path.join(workspace, "widget.tsx"), `
      import { Button, widget } from "@render/sdk";
      export default widget({
        "schemaVersion": 1,
        "name": "Unsupported action",
        "sdkVersion": "0.1.0",
        "size": { "width": 240, "height": 120 },
        "anchor": { "corner": "top-left", "offset": { "x": 24, "y": 24 } },
        "capabilities": [],
        "subscribe": []
      }, () => Button("Play", { type: "invoke", name: "media.play" }));
    `);

    const result = checkWorkspace(workspace, "request-check");

    assert.equal(result.ok, false);
    assert.deepEqual(result.diagnostics, [{
      code: "invalid-widget-tree",
      path: "widget.tsx",
      message: "root.action.name: unsupported action 'media.play'; use render sdk describe WidgetActionName"
    }]);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

test("status consumes a native stop intent exactly once", () => {
  const workspace = mkdtempSync(path.join(os.tmpdir(), "render-stop-intent-"));
  try {
    initWorkspace(workspace, "request-init");
    const running = runWorkspace(workspace, "request-run", { hostPath: "/bin/echo" });
    const intentPath = path.join(workspace, ".render/runtime/stop-intent.json");
    writeFileSync(intentPath, `${JSON.stringify({
      schemaVersion: 1,
      event: "widget.stop.requested",
      requestedAt: "2026-08-08T12:00:00Z",
      processId: running.processId
    })}\n`);

    const first = statusWorkspace(workspace, "request-first-status");
    const second = statusWorkspace(workspace, "request-second-status");
    const stopReceipts = readLifecycleReceipts(workspace)
      .filter((receipt) => receipt.event === "widget.stop.requested");

    assert.equal(first.state.running, false);
    assert.equal(first.state.stopRequested, true);
    assert.equal(first.state.processId, null);
    assert.deepEqual(second.state, first.state);
    assert.equal(existsSync(intentPath), false);
    assert.equal(stopReceipts.length, 1);
    assert.equal(stopReceipts[0].requestId, "request-first-status");
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

test("status discards a stop intent from a superseded host process", () => {
  const workspace = mkdtempSync(path.join(os.tmpdir(), "render-stale-stop-intent-"));
  try {
    initWorkspace(workspace, "request-init");
    const running = runWorkspace(workspace, "request-run", { hostPath: "/bin/echo" });
    const intentPath = path.join(workspace, ".render/runtime/stop-intent.json");
    writeFileSync(intentPath, `${JSON.stringify({
      schemaVersion: 1,
      event: "widget.stop.requested",
      requestedAt: "2026-08-08T12:00:00Z",
      processId: running.processId + 1
    })}\n`);

    const status = statusWorkspace(workspace, "request-status");
    const stopReceipts = readLifecycleReceipts(workspace)
      .filter((receipt) => receipt.event === "widget.stop.requested");

    assert.equal(status.ok, true);
    assert.equal(status.state.running, true);
    assert.equal(status.state.processId, running.processId);
    assert.equal(existsSync(intentPath), false);
    assert.equal(stopReceipts.length, 0);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

test("rollback rejects an unrecorded snapshot before changing live files", () => {
  const workspace = mkdtempSync(path.join(os.tmpdir(), "render-rollback-"));
  try {
    initWorkspace(workspace, "request-init");
    const running = runWorkspace(workspace, "request-run", { hostPath: "/bin/echo" });
    const snapshotRoot = path.join(workspace, ".render/snapshots");
    const unrecordedVersion = "snapshot-unrecorded";
    const unrecordedPath = path.join(snapshotRoot, unrecordedVersion);
    cpSync(path.join(snapshotRoot, running.activeVersion), unrecordedPath, { recursive: true });
    writeFileSync(path.join(unrecordedPath, "widget.tsx"), "unrecorded source");
    writeFileSync(path.join(unrecordedPath, "tree.json"), "{\"kind\":\"unrecorded\"}\n");

    const widgetBefore = readWidget(workspace);
    const treeBefore = readFileSync(path.join(workspace, ".render/runtime/tree.json"), "utf8");
    const metadataBefore = readFileSync(path.join(workspace, ".render/metadata.json"), "utf8");
    const receiptsBefore = readLifecycleReceipts(workspace);

    assert.throws(
      () => restoreSnapshot(workspace, unrecordedVersion, "request-rollback"),
      /snapshot\.restored requires a successful version/
    );
    assert.equal(readWidget(workspace), widgetBefore);
    assert.equal(readFileSync(path.join(workspace, ".render/runtime/tree.json"), "utf8"), treeBefore);
    assert.equal(readFileSync(path.join(workspace, ".render/metadata.json"), "utf8"), metadataBefore);
    assert.deepEqual(readLifecycleReceipts(workspace), receiptsBefore);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

test("move updates the logical anchor and promotes a running snapshot", () => {
  const workspace = mkdtempSync(path.join(os.tmpdir(), "render-move-"));
  try {
    initWorkspace(workspace, "request-init");

    const result = moveWorkspace(
      workspace,
      { corner: "top-right", offsetX: 16, offsetY: 20 },
      "request-move",
      { hostPath: "/bin/echo" }
    );

    assert.equal(result.ok, true);
    assert.equal(result.operation, "move");
    assert.equal(result.running, true);
    assert.deepEqual(extractManifest(readWidget(workspace)).anchor, {
      corner: "top-right",
      offset: { x: 16, y: 20 }
    });
    assert.equal(statusWorkspace(workspace).state.activeVersion, result.activeVersion);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

test("move rejects unsupported corners without changing the source", () => {
  const workspace = mkdtempSync(path.join(os.tmpdir(), "render-move-"));
  try {
    initWorkspace(workspace, "request-init");
    const before = readWidget(workspace);

    const result = moveWorkspace(
      workspace,
      { corner: "middle" },
      "request-move"
    );

    assert.equal(result.ok, false);
    assert.deepEqual(result.diagnostics, [
      { code: "invalid-move", path: "anchor.corner", message: "must be a supported corner" }
    ]);
    assert.equal(readWidget(workspace), before);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

test("move restores the source and runtime manifest when the host cannot run", () => {
  const workspace = mkdtempSync(path.join(os.tmpdir(), "render-move-"));
  try {
    initWorkspace(workspace, "request-init");
    const running = moveWorkspace(
      workspace,
      { corner: "top-left" },
      "request-first-move",
      { hostPath: "/bin/echo" }
    );
    const beforeSource = readWidget(workspace);
    const beforeManifest = readFileSync(path.join(workspace, ".render/runtime/manifest.json"), "utf8");

    const result = moveWorkspace(
      workspace,
      { corner: "bottom-right" },
      "request-failed-move",
      { hostPath: "/nonexistent/RenderHost" }
    );

    assert.equal(running.ok, true);
    assert.equal(result.ok, false);
    assert.equal(readWidget(workspace), beforeSource);
    assert.equal(
      readFileSync(path.join(workspace, ".render/runtime/manifest.json"), "utf8"),
      beforeManifest
    );
    assert.equal(statusWorkspace(workspace).state.activeVersion, running.activeVersion);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

test("move restores the source when the lifecycle throws unexpectedly", () => {
  const workspace = mkdtempSync(path.join(os.tmpdir(), "render-move-"));
  try {
    initWorkspace(workspace, "request-init");
    const before = readWidget(workspace);
    writeFileSync(path.join(workspace, ".render/metadata.json"), "{\n");

    const result = moveWorkspace(
      workspace,
      { corner: "top-right" },
      "request-throwing-move",
      { hostPath: "/bin/echo" }
    );

    assert.equal(result.ok, false);
    assert.equal(result.diagnostics[0].code, "move-failed");
    assert.equal(readWidget(workspace), before);
    assert.equal(existsSync(path.join(workspace, ".render/runtime/manifest.json")), false);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

function readWidget(workspace) {
  return readFileSync(path.join(workspace, "widget.tsx"), "utf8");
}
