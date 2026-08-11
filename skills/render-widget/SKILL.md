---
name: render-widget
description: Create, run, remix, and recover native macOS widgets through Render's SDK and workspace-scoped CLI.
---

# Render widget authoring

Use this skill when a user asks for a desktop widget. Render widgets are native macOS desktop surfaces authored through the canonical `@render/sdk` contract. The widget source of truth is `widget.tsx` inside a dedicated Render workspace.

Use the installed `render` command when available. When working directly from this repository, replace `render` in the examples with `node bin/render.mjs`.

## Operating contract

- Work only inside the requested or newly created Render workspace.
- Do not edit unrelated projects, repository files, or global configuration.
- Use primitives and providers from `@render/sdk`; do not invent DOM, HTML, CSS, browser APIs, webviews, or arbitrary native APIs.
- Keep the manifest explicit: size, optional resizability/window shape, logical anchor, capabilities, provider subscriptions, and connector account requirements must be declared.
- If the widget should be user-resizable, declare `adjustable` with measured min/max bounds and only the responsive modes the widget actually supports. Use the optional render context (`{ mode, size }`) for adaptive layout; do not scale blindly or create a private resize primitive.
- Treat CLI diagnostics as the source of truth. Fix the reported path and message before trying to run again.
- A failed candidate must never replace the last-known-good widget.
- Do not claim an integration works when its provider, action contract, or capability enforcement is not shipped.
- Conjure creates a source Widget, Share preserves that readable source artifact, and Remix patches the installed source in place; never substitute a compiled artifact, workspace pointer, DOM, HTML, CSS, webview, or private native view.

## Required workflow

### 1. Discover the available contract

The catalog is the authoritative, agent-readable SDK contract. Do not infer an API from a summary or invent a missing primitive. Inspect the full JSON contract before authoring:

```bash
render sdk list --json
render sdk describe <primitive-or-provider-or-type> --json
```

Each described item includes its exact `importPath`, TypeScript `signature`, canonical `example`, and any `notes` or required declarations. Select only cataloged primitives, styles, types, providers, actions, and capabilities. A name in the roadmap is not an import: use it only when the catalog describes it as supported for the active SDK version.

If the request needs something missing—such as a provider, action, or connector whose catalog status is `planned` or `contract-only`—report the exact catalog item and status, explain what host contract is absent, and stop that part of the widget. Do not substitute fake data, a browser fallback, a private native API, or an invented Render API. If the supported design needs network, filesystem, app, account, or other machine access, declare the narrowest capability and ask the user for permission before proceeding.

For the Phase 9 surface, the roadmap families are layout, typography/content, visuals, controls/actions, collections/data, and providers/integrations. The shipped first slice is `Box`, `Spacer`, `Divider`, `Icon`, `Image`, `Button`, `TextField`, `TextArea`, `Toggle`, `Slider`, `Countdown`, `Progress`, `Grid`, `Gradient`, `Texture`, `Clip`, `Transform`, `SegmentedProgress`, `Spectrum`, `Animate`, typed actions/provider states, persistent `useWidgetState`, and the JSX runtime. `TextField`, `TextArea`, `Toggle`, `Slider`, and `Countdown` can write host-owned state when passed a state binding. Generic collection controls and arbitrary state mutation actions are not part of the contract; the high-level `Calendar` primitive owns its typed Calendar Item and Calendar Collection lifecycle. Treat any item as unavailable until `render sdk list --json` and `render sdk describe ... --json` expose its exact contract and support status.

### Visual widgets

The visual-shell fixture is a native visual reference, not a Spotify player. Agents may use these implemented visual APIs, but must not substitute CSS, webviews, inline SVG execution, private icon fonts, remote artwork, or fake provider data:

- `Box` + `Gradient` + `Texture({ kind: "builtin", name: "grain" | "grid" })` for a colored native shell.
- `Image({ kind: "asset", name: "..." })` for a static bundled artwork reference. Spotify artwork retrieval remains a separate provider contract.
- Declare real workspace files in the manifest `assets` list; built-in grain/grid textures do not need an asset file.
- Declare each local `.ttf` or `.otf` in both `assets` and `fonts` (for example, `"fonts": [{ "asset": "Display.ttf", "family": "Display" }]`). The native host registers declared fonts before constructing the Widget tree; use the font's declared family in the existing font style.
- `Icon("<lucide-name>")` for the complete SDK-owned catalog pinned by `lucide-static@1.26.0`; inspect `SDK_ICON_NAMES` or `render sdk describe Icon --json` instead of guessing. Geometry stays identical across macOS releases and unknown host symbols fail `render check`.
- For custom icon geometry, keep a non-executable SVG under `assets/`, declare it in `manifest.assets`, and render it through `Image({ kind: "asset", name: "custom.svg" }, { tint: "#ffffff" })`. Inline SVG path parsing is not part of the Widget interface.
- `SegmentedProgress` for bounded discrete progress and `Spectrum` for a finite array of numeric bars.
- `Animate` for a serializable property transition with explicit duration, easing, and repeat policy; no callbacks or timers.
- Use `WidgetStyle.interaction` for native cursor, hover, pressed, focus, and disabled appearances. Keep the state declarative; do not emulate controls with timers or hidden actions.

Use [`examples/visual-shell/widget.tsx`](../../examples/visual-shell/widget.tsx) as the basic reference composition and [`examples/weaver-parity/widget.tsx`](../../examples/weaver-parity/widget.tsx) as the richer native UI reference. Preserve the licensing notices in each fixture. Verify the exact signatures with `render sdk describe <name> --json`.

### Persistent widget-owned state

Use `useWidgetState` for small JSON-safe scalar values (text, numbers, and booleans) that belong to one widget workspace and must survive relaunches:

```tsx
import { Column, Text, TextField, Toggle, useWidgetState } from "@render/sdk";

const title = useWidgetState("title", "Untitled");
const completed = useWidgetState("completed", false);

Column([
  Text(useWidgetState("status", "Ready")),
  TextField(title),
  Toggle(completed)
]);
```

The native host restores saved values before rendering and persists edits from bound `TextField`, `TextArea`, `Toggle`, `Slider`, and `Countdown` controls. State is scoped to the widget workspace, accepts only JSON-safe scalar values, and does not require a filesystem capability. If a saved value no longer matches its binding, the host uses the declared initial value so a stale preference cannot prevent relaunch. Use distinct keys for independent values; arbitrary state writes are not exposed.

### Calendar widgets

Use `Calendar` for a native schedule surface. Inspect the primitive and its domain types before authoring:

```bash
render sdk describe Calendar --json
render sdk describe CalendarSourceReference --json
render sdk describe CalendarCollection --json
render sdk describe CalendarItem --json
render sdk describe CalendarSchedule --json
render sdk describe CalendarRecurrenceRule --json
```

For a writable calendar, declare a portable logical source role:

```tsx
import { Calendar } from "@render/sdk";

Calendar({ source: { role: "primary" } });
```

The host binds that role to local Calendar Collections outside `widget.tsx`. Local Calendar Source storage is shared across installed widgets and requires no filesystem capability. The native view owns collection filtering, Calendar Item and Calendar Collection editing, recurring-series versus single-occurrence changes, conflict display, pending writes, and actionable failures. It preserves the selected date while its header cycles `compact` (today), `expanded` (week), and `maximized` (month). Calendar supplies those responsive modes by default; only declare `adjustable.responsive.modes` when the whole Widget needs custom measured bounds.

Use literal `collections` and `items` only for a read-only portable view. Timed schedules require RFC 3339 `start`/`end` instants plus an IANA `timeZone`; all-day schedules use ISO calendar dates and an exclusive `endDateExclusive`. Optional recurrence rules support daily, weekly, monthly, or yearly series with interval, until-date, or occurrence-count endings. The source expands only the visible range and owns exceptions and cancellations. EventKit and Apple Calendar account access are not shipped by this local-source implementation.

For the Phase 9 surface, the roadmap families are layout, typography/content, visuals, controls/actions, collections/data, and providers/integrations. The shipped first slice includes `Box`, `GlassPanel`, `MediaCard`, `Spacer`, `Divider`, `Icon`, `Image`, `Artwork`, `Button`, `TransportControls`, `TextField`, `TextEditor`, `Toggle`, `Timer`, `TaskList`, `Calendar`, `List`, `Visualizer`, `YouTubePlayer`, `ScrollView`, `Progress`, and `Grid`, typed actions/provider states, the JSX runtime, and the host-owned `WidgetAdjustable`/`WidgetRenderContext` contract. `GlassPanel`, `MediaCard`, `Artwork`, `TransportControls`, and `Visualizer` are composable patterns, not private widget code: they inherit Render's semantic theme and accept only documented typed overrides. `Timer`, `TaskList`, `Calendar`, and `TextEditor` are host-owned stateful primitives: timers persist countdown state across relaunch, task lists support direct editing and persistence, calendars use a shared source-owned item lifecycle, and editors persist user text. `List` is the generic read-only collection surface in this slice; use `WidgetListItem` for static rows or a structured provider such as `reminders.items`. `YouTubePlayer` is the explicit network-backed media surface: it accepts a validated YouTube video ID, requires `network` in the manifest, and supports a persisted native link-input toggle through `allowLinkInput`. Use stable keys for stateful nodes so user data survives remixes and reordering. Treat any item as unavailable until `render sdk list --json` and `render sdk describe ... --json` expose its exact contract and support status.

### Native design system

Render widgets are dark-first, rounded native surfaces with semantic styling rather than arbitrary CSS. Declare the widget's theme in the manifest when it should offer a user-selectable visual family; the host persists the user's choice locally while shared source retains only declared defaults:

```tsx
theme: {
  default: "dark-glass",
  options: ["dark-glass", "light", "monochrome", "retro"]
}
```

Prefer the pattern primitives for polished compositions. `GlassPanel` is the general translucent panel, `MediaCard` is a compact media surface, `Artwork` is a clipped media image, `TransportControls` composes explicit playback actions, and `Visualizer` provides honest clock-driven bars, waveform, or rings. A visualizer may bind to a playback state provider; it must show loading/unavailable states and must not fabricate audio bands. `tempo` changes visual response rate only—it does not alter third-party playback speed.

Use `WidgetStyle` semantic fields (`material`, `role`, `density`, and `tokens`) before explicit color overrides. The native host resolves those fields through the active theme and keeps the settings, resize, lock, and recovery controls in host-managed chrome for every widget. Keyboard focus and accessible labels are provided by the native surface. If a request needs a raw CSS property, browser view, or private native control, report the missing SDK contract instead of bypassing the catalog.

### 2. Create or identify an isolated workspace

For a new widget, use the canonical scaffold. It creates an isolated workspace and a valid SDK-only `widget.tsx`:

```bash
render scaffold --workspace "$WORKSPACE"
```

`render init` remains available as the compatibility spelling for creating the same default workspace. If the workspace already contains `widget.tsx`, preserve its identity and remix it in place. Never create a second active widget for a remix request.

### 3. Author `widget.tsx`

Import only from `@render/sdk`. Keep the widget declarative and serializable:

```tsx
import { Column, Gauge, Text, useProvider, widget } from "@render/sdk";

export default widget({
  "schemaVersion": 1,
  "name": "System Monitor",
  "sdkVersion": "0.1.0",
  "size": { "width": 320, "height": 180 },
  "anchor": { "corner": "top-left", "offset": { "x": 24, "y": 24 } },
  "capabilities": [],
  "subscribe": ["system.cpu", "system.memory"]
}, () => Column([
  Text("CPU"),
  Gauge(useProvider("system.cpu"), 100),
  Text("Memory"),
  Gauge(useProvider("system.memory"), 100)
]));
```

The scaffold above is the canonical CPU/RAM example. It is also the canonical example for the first provider-backed widget path. For another composition, inspect every primitive with `render sdk describe <name> --json` and copy its documented signature and example. The current runtime supports all cataloged layout, content, control, and progress primitives, plus constrained typed styles and automatic TSX. Use `Countdown` for a user-facing timer with native start, pause, reset, and duration selection; `useTimer` remains cataloged only for a future generic host-scheduled render-update contract. Image URL/provider sources are cataloged gaps and `render check` rejects them until their capability-backed providers ship. Every future primitive must ship as SDK type, JSX/runtime contract, catalog entry, native renderer, validation, agent documentation, focused tests, and performance evidence before the skill may use it.

The scaffold above is the canonical CPU/RAM example. It is also the canonical example for the first provider-backed widget path. For another composition, inspect every primitive with `render sdk describe <name> --json` and copy its documented signature and example. The current runtime supports all cataloged layout, content, control, task-list, timer, scroll, editor, media-pattern, and progress primitives, plus constrained typed styles and automatic TSX. `useTimer` remains cataloged for a future host-scheduled update binding; use `Timer` for a visible host-owned countdown surface. Image URL/provider sources are cataloged gaps and `render check` rejects them until their capability-backed providers ship. Every future primitive must ship as SDK type, JSX/runtime contract, catalog entry, native renderer, validation, agent documentation, focused tests, and performance evidence before the skill may use it.

For stateful study or planning widgets, inspect the exact contracts before authoring. `Timer` includes an in-widget duration editor; `TaskList` includes direct editing, completion, add/remove, reorder, and clear-completed controls; `DateTimePicker` provides a native persisted date/time selection:

```bash
render sdk describe Timer --json
render sdk describe TaskList --json
render sdk describe WidgetTaskItem --json
render sdk describe List --json
render sdk describe WidgetListItem --json
render sdk describe YouTubePlayer --json
render sdk describe YouTubePlayerProps --json
render sdk describe ScrollView --json
render sdk describe TextEditor --json
render sdk describe DateTime --json
render sdk describe DateTimePicker --json
```

For an adjustable widget, inspect the exact contract before authoring:

```bash
render sdk describe WidgetAdjustable --json
render sdk describe WidgetRenderContext --json
```

The host exposes native resize handles when `adjustable.enabled` is true. The settings panel also exposes width/height, lock, reset, and declared responsive modes. Use these explicit operations for agent-driven changes:

```bash
render resize --workspace "$WORKSPACE" --width 420 --height 300 --json
render mode --workspace "$WORKSPACE" --mode compact --json
render mode --workspace "$WORKSPACE" --mode auto --json
render reset-size --workspace "$WORKSPACE" --json
```

Size, mode, lock state, and placement persist locally across relaunches. They are runtime preferences, not shared source state. If a remix removes the saved mode, Render switches to `auto`, reports the recovery, and keeps the last-known-good widget active.

For network or filesystem access, declare the narrowest required capability and ask the user for permission before proceeding. Never place credentials or tokens in `widget.tsx`.

For an authenticated integration, declare the connector and exact scopes in the manifest. The current contract-only Spotify shape is:

```tsx
"accounts": [{
  "connector": "spotify",
  "scopes": [
    "user-read-private",
    "user-read-playback-state",
    "user-read-currently-playing",
    "user-modify-playback-state"
  ]
}]
```

`RenderHost` owns OAuth, secure credential storage, refresh, API calls, and permission state. Never put access tokens, refresh tokens, client secrets, or arbitrary OAuth URLs in the widget source. Spotify is implemented when `render sdk describe spotify --json` reports `status: "implemented"`, but the local host still needs a Spotify client ID configured before authorization can open.

OAuth success does not guarantee playback access. Spotify playback endpoints
require Premium access; if the host reports HTTP 403, explain that limitation
and keep the widget in an explicit unavailable state. Do not invent track,
progress, volume, or device data and do not ask the agent to regenerate the
widget as though this were a TSX error.

For native macOS Reminders, inspect the implemented connector and each
provider/action before authoring:

```bash
render sdk describe reminders --json
render sdk describe reminders.account --json
render sdk describe reminders.items --json
render sdk describe reminders.incompleteCount --json
render sdk describe reminders.next.title --json
render sdk describe reminders.next.dueDate --json
render sdk describe reminders.create --json
render sdk describe reminders.update --json
render sdk describe reminders.complete --json
render sdk describe reminders.delete --json
```

Declare the exact account scopes in the manifest:

```tsx
"accounts": [{
  "connector": "reminders",
  "scopes": ["reminders.read", "reminders.write"]
}]
```

Use provider bindings for redacted status/count/next-item display and
explicit action payloads for mutations. `reminders.create` requires
`{ title }` and accepts optional `listName` and ISO `dueDate`;
`reminders.update` requires an opaque `id` and accepts `title`, `dueDate`
(or `null`), and `completed`; `reminders.complete` requires `id` and
defaults `completed` to `true`; `reminders.delete` requires `id`. The
native host asks for permission through the settings panel and keeps
EventKit objects out of the widget. Run `npm run package:host` before using
permission-gated providers; the generated app bundle carries
`NSRemindersFullAccessUsageDescription` so macOS can show the system prompt.
`List(useProvider("reminders.items"))` is read-only in this slice; use the
explicit Reminders actions for mutations until row action bindings ship.

### 4. Validate before running

```bash
render check --workspace "$WORKSPACE" --json
```

The JSON result is the machine-readable contract. Resolve every diagnostic before invoking the native host.

For a visual widget, this check is mandatory: validate the real workspace against the active catalog and stop if a planned visual item is not implemented. Never report a visual fixture as running merely because its source parses.

### 5. Run and confirm the live state

```bash
render run --workspace "$WORKSPACE" --json
render status --workspace "$WORKSPACE" --json
```

Wait for the status result to report the active widget as running and, when native supervision is available, `worker.status` as `ready`. The status JSON also exposes the worker protocol version, worker process ID, restart count, latest resource sample, and actionable diagnostics. For iterative edits, use:

```bash
render run --workspace "$WORKSPACE" --watch
```

When several isolated widgets need lifecycle operations, use the fleet seam.
Repeat `--workspace` for each widget; the operation continues for the other
workspaces if one workspace reports a diagnostic:

```bash
render fleet run \
  --workspace "$HOME/RenderWidgets/system-monitor" \
  --workspace "$HOME/RenderWidgets/study-timer" \
  --json
render fleet status \
  --workspace "$HOME/RenderWidgets/system-monitor" \
  --workspace "$HOME/RenderWidgets/study-timer" \
  --json
render fleet stop \
  --workspace "$HOME/RenderWidgets/system-monitor" \
  --workspace "$HOME/RenderWidgets/study-timer" \
  --json
render fleet logs \
  --workspace "$HOME/RenderWidgets/system-monitor" \
  --json
render fleet relaunch --json
```

Fleet status reconciles stale process records and marks a workspace stopped
instead of reporting a dead process as running. Native fleet runs keep a
detached supervisor over the per-widget host processes; a dead widget host is
restarted without replacing another widget. Each workspace exposes its host
and worker process records and a widget-scoped log stream. The Settings
button's Stop Widget action records an intentional stop for that workspace
before terminating it, so it does not get relaunched as a crash while sibling
widgets continue running. The future XPC transport may replace the supervisor
plumbing without changing this contract.
`fleet relaunch` consumes the persisted registry, so a future login item can
restore registered widgets without reconstructing workspace paths.

Successful edits update the existing widget in place. The first prototype is draggable; placement is persisted by the native host. The implemented local providers are `system.cpu`, `system.memory`, and `system.time`; `system.time` is rendered as the host-local clock when bound to `Text`. Spotify providers/actions are host-backed and remain explicit unavailable states until the user connects an account.

### 6. Remix, move, and recover

- For a visual remix, edit the existing `widget.tsx`, then run `render check` and `render run` again.
- For logical movement, update the manifest anchor rather than hard-coding screen coordinates.
- `resizable` defaults to `true`, so the native host can resize a widget from its edges and corners. Use `windowShape: "circle"` when the entire desktop surface should be circular; a `Shape` node alone only changes pixels inside the host surface.
- To move through the lifecycle boundary, use a logical corner and optional offsets:

```bash
render move --workspace "$WORKSPACE" --corner top-right --offset-x 24 --offset-y 24 --json
```

- Never pass raw screen coordinates to `render move`.
- If a candidate fails, inspect `render status --json`; keep the last-known-good version running.
- If the worker exits, inspect `render status --json` while it reports `restarting`; the native supervisor retains the current tree and retries with bounded backoff.
- Do not treat a `restarting` worker as a blank-widget success. Wait for `worker.status: "ready"` or use the diagnostic path to repair the candidate.
- To restore a prior successful version, run:

```bash
render rollback --workspace "$WORKSPACE" --version <snapshot-version>
```

Report the resulting active and last-known-good versions to the user.

For visual widgets, the acceptance loop is `check --json`, `run`, visible verification, then an intentional failed edit followed by last-known-good recovery. Keep the prior visible version active while a visual candidate is invalid or unavailable, and record any missing visual catalog entry as the repair path.

## North-star behavior

The long-term goal is to handle requests such as “I need a mini 4x4 widget that plays my Spotify music.” The SDK now exposes the generic account requirement, Spotify playback providers/actions, secure host authorization, and Render-owned permission UI. The agent must still configure the local Spotify client ID and let the user accept permissions before claiming the widget is connected.
