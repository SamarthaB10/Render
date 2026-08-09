import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildRuntimeTree } from "../src/runtime.mjs";
import { compileWidgetCandidate } from "../src/widget-candidate.mjs";
import { checkWorkspace, initWorkspace } from "../src/workspace.mjs";

const manifest = {
  schemaVersion: 1,
  name: "Candidate",
  sdkVersion: "0.1.0",
  size: { width: 240, height: 120 },
  anchor: { corner: "top-left", offset: { x: 0, y: 0 } },
  capabilities: [],
  subscribe: []
};

function sourceFor(render, overrides = {}) {
  return `
    import { Text, widget } from "@render/sdk";
    export default widget(${JSON.stringify({ ...manifest, ...overrides })}, () => ${render});
  `;
}

test("compiles one manifest and tree artifact from valid TSX", () => {
  const source = `
    import { Column, Text, widget } from "@render/sdk";
    export default widget(${JSON.stringify(manifest)}, () => (
      <Column><Text>Ready</Text></Column>
    ));
  `;
  const artifact = compileWidgetCandidate({
    source,
    filename: "widget.tsx"
  });

  assert.deepEqual(artifact, {
    manifest,
    tree: {
      kind: "column",
      children: [{ kind: "text", text: "Ready" }]
    }
  });
});

test("validates declared assets against the candidate workspace", () => {
  const workspace = mkdtempSync(path.join(os.tmpdir(), "render-candidate-"));
  try {
    assert.throws(
      () => compileWidgetCandidate({
        source: sourceFor('Text("Missing asset")', { assets: ["missing.png"] }),
        filename: path.join(workspace, "widget.tsx"),
        workspace
      }),
      /assets\[0\]: asset file does not exist at assets\/missing\.png/
    );
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});

test("rejects imports outside the SDK boundary with an actionable diagnostic", () => {
  const source = sourceFor('Text("Nope")').replace(
    'import { Text, widget } from "@render/sdk";',
    'import { Text, widget } from "@render/sdk";\nimport "node:fs";'
  );

  assert.throws(
    () => compileWidgetCandidate({ source, filename: "widget.tsx" }),
    (error) => {
      assert.deepEqual(error.diagnostics, [{
        code: "unsupported-import",
        path: "widget.tsx:3",
        message: "imports must come from @render/sdk"
      }]);
      return true;
    }
  );
});

test("preserves empty-source diagnostics at the candidate boundary", () => {
  assert.throws(
    () => compileWidgetCandidate({ source: "", filename: "widget.tsx" }),
    (error) => {
      assert.deepEqual(error.diagnostics, [{
        code: "empty-widget-source",
        path: "widget.tsx",
        message: "widget.tsx must contain TSX source"
      }]);
      return true;
    }
  );
});

test("reports manifest validation diagnostics through the candidate seam", () => {
  assert.throws(
    () => compileWidgetCandidate({
      source: sourceFor('Text("Invalid")', { schemaVersion: 2 }),
      filename: "widget.tsx"
    }),
    (error) => {
      assert.deepEqual(error.diagnostics, [{
        code: "invalid-manifest",
        path: "schemaVersion",
        message: "must equal 1"
      }]);
      return true;
    }
  );
});

test("reports tree semantic diagnostics through the candidate seam", () => {
  assert.throws(
    () => compileWidgetCandidate({
      source: sourceFor('Text("")'),
      filename: "widget.tsx"
    }),
    (error) => {
      assert.deepEqual(error.diagnostics, [{
        code: "invalid-widget-tree",
        path: "widget.tsx",
        message: "root.text: text nodes require text or a provider"
      }]);
      return true;
    }
  );
});

test("materializes persisted state in the candidate tree", () => {
  const source = sourceFor('Text(useWidgetState("status", "Ready"))').replace(
    "{ Text, widget }",
    "{ Text, useWidgetState, widget }"
  );

  const { tree } = compileWidgetCandidate({
    source,
    filename: "widget.tsx",
    state: { status: "Saved" }
  });

  assert.deepEqual(tree, {
    kind: "text",
    text: "Saved",
    state: { key: "status", initial: "Ready" }
  });
});

test("buildRuntimeTree remains a tree-only compatibility adapter", () => {
  const source = sourceFor('Text("Compatible")');

  assert.deepEqual(
    buildRuntimeTree(source),
    compileWidgetCandidate({ source }).tree
  );
});

test("runtime and workspace modules do not import each other", () => {
  const runtimeSource = readFileSync(new URL("../src/runtime.mjs", import.meta.url), "utf8");
  const workspaceSource = readFileSync(new URL("../src/workspace.mjs", import.meta.url), "utf8");

  assert.match(runtimeSource, /from "\.\/workspace\.mjs"/);
  assert.doesNotMatch(workspaceSource, /from "\.\/runtime\.mjs"/);
});

test("workspace check preserves its public result shape", () => {
  const workspace = mkdtempSync(path.join(os.tmpdir(), "render-candidate-check-"));
  try {
    initWorkspace(workspace, "request-init");
    const checked = checkWorkspace(workspace, "request-check");

    assert.deepEqual(JSON.parse(JSON.stringify(checked)), {
      requestId: "request-check",
      operation: "check",
      workspace,
      ok: true,
      diagnostics: []
    });
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
});
