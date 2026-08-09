# Parallel handoff: Widget candidate evaluation + Widget lifecycle

## Objective

Implement two architecture deepening changes with two Claude agents working in
parallel, then integrate both into a new common branch:

1. Move Widget candidate evaluation behind one deep module interface used by
   check, run preparation, and the worker.
2. Make Widget lifecycle transitions policy-owned events rather than
   caller-authored state objects, including the native intentional-stop path.

The common integration branch is:

```text
refactor/widget-evaluation-lifecycle
```

The implementation branches are:

```text
refactor/widget-candidate-evaluation
refactor/widget-lifecycle-policy
```

## Repository state and safety

Base both worktrees on this reviewed commit:

```text
7f3e7774bdb731d517843324f5c41cacffcf8192
```

The current `codex/fix-widget-launch` worktree has unrelated uncommitted work:

```text
Sources/RenderHost/RenderHostMain.swift
Sources/RenderHost/WidgetTreeView.swift
Sources/RenderHost/WorkerSession.swift
scripts/package-render-host.mjs
test/native-renderer.test.mjs
```

Preserve that worktree. Create clean sibling worktrees from the explicit commit;
do not stash, reset, clean, or switch the current worktree.

Run from `/Users/samarthab/Documents/ai-native widgets`:

```bash
git worktree add -b refactor/widget-evaluation-lifecycle \
  "../render-widget-architecture-integration" \
  7f3e7774bdb731d517843324f5c41cacffcf8192

git worktree add -b refactor/widget-candidate-evaluation \
  "../render-widget-candidate" \
  refactor/widget-evaluation-lifecycle

git worktree add -b refactor/widget-lifecycle-policy \
  "../render-widget-lifecycle" \
  refactor/widget-evaluation-lifecycle
```

This handoff file is uncommitted in the original worktree. Both agents should
read it from this absolute path:

```text
/Users/samarthab/Documents/ai-native widgets/tasks/widget-candidate-lifecycle-handoff.md
```

## Shared architectural constraints

Read `AGENTS.md`, `CONTEXT.md`, `docs/domain-glossary.md`, and
`docs/specs/authoritative-widget-contract.md` before editing.

Preserve these invariants:

- The canonical Widget contract remains the Widget seam.
- Candidate validation precedes promotion.
- A failed candidate never replaces the active or last-known-good version.
- Worker isolation remains real; do not pass host capabilities into Widget
  source or bypass the worker to save a compile.
- Existing CLI JSON shapes and compatibility fields remain backwards
  compatible.
- Diagnostics remain actionable to a fresh agent.
- No new dependency, config, environment variable, service, or numeric limit.
- Tests exercise the deep module interface and observable behavior, not private
  helpers.

The deliberate cross-process duplication is acceptable: CLI validation and
worker evaluation may each execute once because they run on different sides of
the isolation seam. Repeated transpilation, manifest extraction, or validation
within one evaluation path is not acceptable.

## Parallel ownership contract

During the parallel phase, file ownership is exclusive:

| Area | Candidate agent | Lifecycle agent |
| --- | --- | --- |
| `src/runtime.mjs` | Owns | Must not edit yet |
| `src/workspace.mjs` | Owns | Must not edit yet |
| `src/worker.mjs` | Owns | Must not edit |
| `src/widget-candidate.mjs` | Creates and owns | Must not edit |
| Candidate-focused tests | Owns | Must not edit |
| `src/lifecycle.mjs` | Must not edit | Owns |
| Lifecycle policy tests | Must not edit | Owns |
| `WidgetHostSession.swift` | Must not edit | Owns |
| Native stop-intent tests | Must not edit | Owns |
| Contract/schema/generated files | Must not edit | Must not edit |
| Docs/domain model | Integration phase only | Integration phase only |

If a task appears to require a file owned by the other agent, record the needed
change in the commit message or final handoff. Do not cross ownership during the
parallel phase.

## Agent A: Widget candidate evaluation

### Mission

Extract the existing Widget compilation behavior from runtime orchestration into
one deep module. Preserve the implementation behavior; change the seam and remove
duplicated work.

### Target interface

Prefer one external interface with this conceptual shape:

```js
compileWidgetCandidate({
  source,
  filename,
  workspace,
  state,
  mode,
  size
}) -> { manifest, tree }
```

Names may change when code evidence supports a clearer domain term. Keep the
interface small. Import validation, manifest extraction and validation, TSX
execution, tree semantic validation, canonical schema validation, and state
materialization belong behind it.

Keep `buildRuntimeTree` as a compatibility adapter during this change because it
is a widely used existing test and caller surface. It should delegate to the new
module and return only `tree`.

### Required work

1. Create `src/widget-candidate.mjs` and move the existing candidate-evaluation
   implementation behind its interface without splitting validation into
   shallow per-rule modules.
2. Remove the `workspace -> runtime -> workspace` import cycle.
3. Make `checkWorkspace` use the candidate module once. It should return the
   existing result shape and diagnostics.
4. Make unsupervised `prepareRun` consume the `{ manifest, tree }` artifact
   without repeating manifest extraction or compilation after check.
5. Make `src/worker.mjs` use the same candidate module and return its manifest
   and tree without extracting the manifest again.
6. Preserve supervised isolation: the worker still evaluates the immutable
   session source. CLI validation may run separately before supervisor handoff.
7. Preserve every current error code, path, result field, runtime artifact, and
   last-known-good behavior unless a focused test proves an existing result is
   internally inconsistent.

### Tests and completion criteria

Add focused tests through the candidate interface. Cover:

- valid TSX returns one manifest/tree artifact;
- workspace-aware asset validation;
- unsupported imports;
- manifest diagnostics;
- tree semantic diagnostics;
- persisted state materialization;
- worker output uses the same artifact;
- compatibility `buildRuntimeTree` behavior;
- no import cycle between `runtime.mjs` and `workspace.mjs`.

The task is complete when:

- all evaluation call sites cross the same seam;
- no caller separately extracts a manifest after compiling that candidate;
- runtime orchestration no longer owns the validation implementation;
- existing Node tests and the focused new tests pass;
- the diff contains no lifecycle-policy redesign.

Run:

```bash
npm test
npm run typecheck
npm run contract:check
git diff --check
git status --short
```

Commit with:

```text
refactor(runtime): isolate widget candidate evaluation
```

### Suggested skills

- `codebase-design` for the deep module interface and seam placement.
- `tdd` for interface-first behavior coverage.
- `diagnosing-bugs` only if a current test exposes unclear behavior.

### Agent A launch prompt

```text
Read /Users/samarthab/Documents/ai-native widgets/tasks/widget-candidate-lifecycle-handoff.md completely. You are Agent A. Work only in /Users/samarthab/Documents/render-widget-candidate on branch refactor/widget-candidate-evaluation. Execute the Agent A section and obey the parallel ownership contract. Commit the completed change, report the commit SHA and exact tests, then stop. Do not merge branches.
```

## Agent B: Widget lifecycle policy

### Mission

Turn the lifecycle module from a persistence helper into the policy owner while
keeping compatibility for Agent A during the parallel phase.

### Target interface

Prefer an intent-oriented interface with this conceptual shape:

```js
applyLifecycleEvent(workspace, event) -> state
```

Events carry facts rather than a caller-authored next state. The lifecycle
implementation derives legal state, compatibility fields, process identity,
last-known-good preservation, and the receipt.

The event set must cover the existing domain transitions:

- workspace created;
- candidate promoted;
- candidate failed;
- host started;
- rollback restored;
- intentional stop requested;
- stale process observed.

Use the existing state names and receipt event names unless a compatibility test
demonstrates that a name is wrong. Keep `persistLifecycleState` as a temporary
compatibility adapter during the parallel phase so Agent A remains independent.

### Parallel-phase work

1. Deepen `src/lifecycle.mjs` around events and a pure state transition
   implementation.
2. Make the event implementation own transition legality, compatibility field
   derivation, metadata persistence, and receipt creation.
3. Add focused lifecycle tests that call the event interface. Cover legal and
   illegal transitions, last-known-good preservation, stale process cleanup,
   intentional stop, diagnostics, and receipt content.
4. Replace the native host's direct `.render/metadata.json` mutation with a
   narrow internal stop-intent artifact under `.render/runtime/`. The Swift host
   emits the intent; Node remains the lifecycle policy owner.
5. Add a focused test for the stop-intent shape without editing Node consumers
   owned by Agent A.
6. Preserve `persistLifecycleState` behavior so the full existing suite remains
   green before integration.

The lifecycle agent must stop after committing this parallel-phase work. It must
not edit `runtime.mjs`, `workspace.mjs`, `worker.mjs`, fleet files, or docs until
Agent A has merged into the common branch.

### Parallel-phase tests and completion criteria

Run:

```bash
node --test test/lifecycle.test.mjs test/lifecycle-policy.test.mjs
npm test
swift build
git diff --check
git status --short
```

If test filenames differ, report the exact focused command used.

Commit with:

```text
refactor(lifecycle): centralize widget transition policy
```

The parallel phase is complete when the new event interface and native intent
exist, compatibility callers still pass, and shared orchestration files are
untouched.

### Suggested skills

- `codebase-design` for event seam depth and locality.
- `tdd` for lifecycle transition and receipt behavior.
- `diagnosing-bugs` for last-known-good or process-state regressions.

### Agent B launch prompt

```text
Read /Users/samarthab/Documents/ai-native widgets/tasks/widget-candidate-lifecycle-handoff.md completely. You are Agent B. Work only in /Users/samarthab/Documents/render-widget-lifecycle on branch refactor/widget-lifecycle-policy. Execute only the Agent B parallel-phase section and obey the ownership contract. Commit the completed phase, report the commit SHA and exact tests, then stop and wait for the integration instruction. Do not merge branches.
```

## Launch both Claude agents

After creating the worktrees, run:

```bash
(cd "../render-widget-candidate" && \
  claude --bg --name "Widget candidate evaluation" \
  "Read /Users/samarthab/Documents/ai-native widgets/tasks/widget-candidate-lifecycle-handoff.md completely. You are Agent A. Execute only the Agent A section, commit, report the SHA and tests, then stop. Do not merge branches.")

(cd "../render-widget-lifecycle" && \
  claude --bg --name "Widget lifecycle policy" \
  "Read /Users/samarthab/Documents/ai-native widgets/tasks/widget-candidate-lifecycle-handoff.md completely. You are Agent B. Execute only the Agent B parallel phase, commit, report the SHA and tests, then stop and wait. Do not merge branches.")
```

Manage the background sessions with:

```bash
claude agents
```

## Ordered integration into the common branch

Do not begin this section until both agents have committed clean branches and
reported their test results.

### 1. Merge Agent A

From the integration worktree:

```bash
cd "/Users/samarthab/Documents/render-widget-architecture-integration"
git status --short
git merge --no-ff refactor/widget-candidate-evaluation \
  -m "refactor(runtime): merge widget candidate evaluation"
npm test
npm run typecheck
npm run contract:check
```

The integration worktree must be clean before the merge. Stop if it is not.

### 2. Rebase Agent B onto the merged common branch

Tell the existing lifecycle agent through `claude agents`:

```text
Agent A is merged into refactor/widget-evaluation-lifecycle. Rebase refactor/widget-lifecycle-policy onto that branch, then execute the Serial lifecycle integration section in the handoff. Resolve only lifecycle integration conflicts, run all required tests, commit, report the SHA, then stop. Do not merge the branch yourself.
```

### 3. Serial lifecycle integration

Agent B now owns the shared integration files. It must:

1. Replace caller-authored lifecycle state in `workspace.mjs`, `runtime.mjs`, and
   fleet reconciliation with `applyLifecycleEvent` calls.
2. Consume the native stop-intent artifact in Node status/fleet paths and emit
   the intentional-stop lifecycle event and receipt. Consume it idempotently so
   repeated status checks do not append duplicate receipts.
3. Preserve the candidate module interface and compatibility adapter created by
   Agent A. Lifecycle integration must use its `{ manifest, tree }` artifact
   rather than reintroducing manifest extraction or compilation.
4. Remove or privatize `persistLifecycleState` only after `rg` proves every
   production caller has moved to lifecycle events. A compatibility export may
   remain only when an external test or documented interface requires it.
5. Add integration tests through existing CLI/workspace interfaces for:
   promotion, host start, failed candidate, rollback, intentional stop, stale
   process, receipt order, and last-known-good preservation.
6. Update `CONTEXT.md` or `docs/domain-glossary.md` only if implementation
   sharpens a domain term. Keep one authoritative definition.

Run:

```bash
npm test
npm run typecheck
npm run contract:check
swift build
swift test
git diff --check
git status --short
```

Report whether `swift test` executed tests or only built the test bundle on the
available Command Line Tools runtime.

Commit the serial integration with:

```text
refactor(lifecycle): route runtime state through lifecycle events
```

### 4. Merge Agent B

From the integration worktree:

```bash
cd "/Users/samarthab/Documents/render-widget-architecture-integration"
git status --short
git merge --no-ff refactor/widget-lifecycle-policy \
  -m "refactor(lifecycle): merge widget lifecycle policy"
```

Then run the final gate:

```bash
npm test
npm run typecheck
npm run contract:check
swift build
swift test
git diff --check
git status --short
```

The common branch is ready only when the final worktree is clean, all Node tests
pass, Swift builds, contract generation is unchanged, and the final history
contains both implementation commits plus their merge commits.

## Final review checklist

- One candidate-evaluation interface returns manifest and tree.
- `runtime.mjs` no longer contains the evaluation implementation.
- `workspace.mjs` and `runtime.mjs` no longer import each other.
- Check, run preparation, and worker use the same candidate module.
- Lifecycle callers send events/facts, not complete next-state objects.
- Lifecycle policy derives compatibility fields and preserves last-known-good.
- Native intentional stop reaches the Node lifecycle policy and writes one
  receipt.
- Worker isolation and promotion ordering are unchanged.
- Existing CLI JSON and diagnostics remain compatible.
- No contract/schema/generated artifacts changed without an explicit contract
  reason.
- No unrelated current-worktree changes entered either branch.

## Final handoff from the integration branch

Report:

- the two implementation commit SHAs and two merge commit SHAs;
- the exact final test commands and outcomes;
- any compatibility adapter intentionally retained;
- any behavior not manually verified;
- the diff against
  `7f3e7774bdb731d517843324f5c41cacffcf8192`;
- the recommended Conventional Commit title if the common branch is opened as a
  pull request.
