import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const treeView = readFileSync(new URL("../Sources/RenderHost/WidgetTreeView.swift", import.meta.url), "utf8");

test("native renderer handles SDK glass panel, timer, and task list nodes", () => {
  for (const kind of ["glassPanel", "timer", "taskList"]) {
    assert.match(treeView, new RegExp(`case "${kind}"`), `WidgetTreeView is missing a render case for ${kind}`);
  }
  assert.match(treeView, /WidgetTimerView\(/);
  assert.match(treeView, /WidgetTaskListView\(/);
});
