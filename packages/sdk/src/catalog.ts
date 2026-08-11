import {
  WIDGET_ACTION_NAMES,
  WIDGET_ANCHOR_CORNERS,
  WIDGET_CAPABILITIES,
  WIDGET_CONNECTOR_NAMES,
  WIDGET_CONTRACT_CATALOG,
  WIDGET_NODE_KINDS,
  WIDGET_PROVIDER_NAMES,
  WIDGET_THEME_NAMES
} from "./widget-contract.generated.ts";

export type SdkCatalogKind = "primitive" | "style" | "provider" | "connector" | "capability" | "action" | "function" | "type";

export const SDK_PACKAGE = "@render/sdk" as const;
export const SDK_VERSION = "0.1.0" as const;

export interface SdkCatalogItem {
  name: string;
  kind: SdkCatalogKind;
  summary: string;
  importPath: typeof SDK_PACKAGE;
  signature?: string;
  wireName?: string;
  inputs?: string[];
  fields?: string[];
  value?: string;
  example: string;
  status?: "implemented" | "contract-only" | "planned";
  notes?: string[];
}

export const CANONICAL_WIDGET_SOURCE = [
  'import { Column, Gauge, Text, useProvider, widget } from "@render/sdk";',
  "",
  "export default widget({",
  '  "schemaVersion": 1,',
  '  "name": "System Monitor",',
  `  "sdkVersion": "${SDK_VERSION}",`,
  '  "size": { "width": 320, "height": 180 },',
  '  "anchor": { "corner": "top-left", "offset": { "x": 24, "y": 24 } },',
  '  "capabilities": [],',
  '  "subscribe": ["system.cpu", "system.memory"],',
  '  "theme": { "default": "dark-glass", "options": ["dark-glass", "light", "monochrome", "retro"] }',
  "}, () => Column([",
  '  Text("CPU"),',
  '  Gauge(useProvider("system.cpu"), 100),',
  '  Text("Memory"),',
  '  Gauge(useProvider("system.memory"), 100)',
  "]));",
  ""
].join("\n");

const SDK_CATALOG_DETAILS: SdkCatalogItem[] = [
  {
    name: "widget",
    kind: "function",
    summary: "Defines a serializable widget manifest and render function",
    importPath: SDK_PACKAGE,
    signature: "widget(manifest: WidgetManifest, render: (context?: WidgetRenderContext) => WidgetNode): WidgetDefinition",
    inputs: ["manifest", "render"],
    example: "export default widget(manifest, () => Column([Text(\"Hello\")]));",
    notes: ["The manifest must be a JSON-compatible object with quoted keys and values."]
  },
  {
    name: "Column",
    kind: "primitive",
    summary: "Vertical layout container",
    importPath: SDK_PACKAGE,
    signature: "Column(children: WidgetNode[], style?: WidgetStyle): WidgetNode",
    inputs: ["children", "style"],
    example: "Column([Text(\"CPU\"), Gauge(42, 100)])",
    status: "implemented"
  },
  {
    name: "Row",
    kind: "primitive",
    summary: "Horizontal layout container",
    importPath: SDK_PACKAGE,
    signature: "Row(children: WidgetNode[], style?: WidgetStyle): WidgetNode",
    inputs: ["children", "style"],
    example: "Row([Text(\"Left\"), Text(\"Right\")])",
    status: "implemented"
  },
  {
    name: "Stack",
    kind: "primitive",
    summary: "Layered layout container",
    importPath: SDK_PACKAGE,
    signature: "Stack(children: WidgetNode[], style?: WidgetStyle): WidgetNode",
    inputs: ["children", "style"],
    example: "Stack([Shape({ width: 320, height: 180 }), Text(\"Overlay\")])",
    status: "implemented"
  },
  {
    name: "ScrollView",
    kind: "primitive",
    summary: "Native vertically scrollable content container",
    importPath: SDK_PACKAGE,
    signature: "ScrollView(children: WidgetNode[], style?: WidgetStyle): WidgetNode",
    inputs: ["children", "style"],
    example: "ScrollView([Text(\"Long notes\")], { height: 320 })",
    status: "implemented",
    notes: ["The native renderer owns scrolling and keeps overflowing content inside the widget frame."]
  },
  {
    name: "Box",
    kind: "primitive",
    summary: "General native container for grouping and styling children",
    importPath: SDK_PACKAGE,
    signature: "Box(children: WidgetChildren, style?: WidgetStyle): WidgetNode",
    inputs: ["children", "style"],
    example: 'Box([Text("Now playing")], { padding: 12, radius: 8 })',
    status: "implemented",
    notes: ["The native renderer supports box layout and constrained style fields."]
  },
  {
    name: "GlassPanel",
    kind: "primitive",
    summary: "Native material panel with the Render surface hierarchy and theme-aware borders",
    importPath: SDK_PACKAGE,
    signature: "GlassPanel(children: WidgetChildren, style?: WidgetStyle): WidgetNode",
    inputs: ["children", "style"],
    example: 'GlassPanel([Text("Now playing")])',
    status: "implemented",
    notes: ["The native renderer resolves material, semantic role, radius, and border tokens through the active Render theme."]
  },
  {
    name: "MediaCard",
    kind: "primitive",
    summary: "Native media surface with compact theme-aware hierarchy",
    importPath: SDK_PACKAGE,
    signature: "MediaCard(children: WidgetChildren, style?: WidgetStyle): WidgetNode",
    inputs: ["children", "style"],
    example: 'MediaCard([Artwork({ kind: "asset", name: "album-art" }), Text("Track")])',
    status: "implemented",
    notes: ["MediaCard is a composable container; use Artwork and TransportControls inside it for a complete native media surface.", "The native renderer applies the media surface hierarchy and clips the child content to the declared curve."]
  },
  {
    name: "Spacer",
    kind: "primitive",
    summary: "Flexible or fixed empty native space between children",
    importPath: SDK_PACKAGE,
    signature: "Spacer(style?: WidgetStyle): WidgetNode",
    inputs: ["style"],
    example: "Spacer({ width: 8 })",
    status: "implemented",
    notes: ["The native renderer supports explicit size and spacing; spacer remains non-interactive."]
  },
  {
    name: "Divider",
    kind: "primitive",
    summary: "Horizontal or vertical native separator",
    importPath: SDK_PACKAGE,
    signature: 'Divider(orientation?: "horizontal" | "vertical", style?: WidgetStyle): WidgetNode',
    inputs: ["orientation", "style"],
    example: 'Divider("horizontal", { color: "#334155" })',
    status: "implemented",
    notes: ["The native renderer draws horizontal or vertical dividers with native shapes."]
  },
  {
    name: "Text",
    kind: "primitive",
    summary: "Text label or provider value",
    importPath: SDK_PACKAGE,
    signature: "Text(text: string | ProviderBinding | WidgetStateBinding<string | number | boolean>, style?: WidgetStyle): WidgetNode",
    inputs: ["text", "style"],
    example: 'Text("CPU")',
    status: "implemented",
    notes: ["The native renderer displays provider and persisted values as text.", "Pass useProvider(name) to render a provider value or useWidgetState(key, initial) to render a persisted value."]
  },
  {
    name: "TextField",
    kind: "primitive",
    summary: "Native editable single-line text control",
    importPath: SDK_PACKAGE,
    signature: "TextField(text: string | WidgetStateBinding<string>, style?: WidgetStyle): WidgetNode",
    inputs: ["text", "disabled", "style"],
    example: 'TextField("Write a task", { backgroundColor: "#172126" })',
    status: "implemented",
    notes: [
      "The native renderer provides an editable text control.",
      "Pass useWidgetState(key, initial) to persist edits in the widget workspace across relaunches.",
      "The host owns persistence; widget source must not write state files."
    ]
  },
  {
    name: "TextArea",
    kind: "primitive",
    summary: "Native editable multiline writing surface",
    importPath: SDK_PACKAGE,
    signature: "TextArea(text: string | WidgetStateBinding<string>, style?: WidgetStyle): WidgetNode | TextArea({ text, disabled?, style? }): WidgetNode",
    inputs: ["text", "disabled", "style"],
    example: 'TextArea({ text: useWidgetState("notes", ""), style: { width: 320, height: 160 } })',
    status: "implemented",
    notes: [
      "The native renderer provides a scrolling multiline editor for notes, drafts, and scratchpads.",
      "Pass useWidgetState(key, initial) to persist the complete text in the widget workspace across relaunches.",
      "Give the writing surface an explicit height; point or fill widths are supported by the native host.",
      "The host owns persistence; widget source must not write state files."
    ]
  },
  {
    name: "TextEditor",
    kind: "primitive",
    summary: "Native persistent multiline text editor",
    importPath: SDK_PACKAGE,
    signature: "TextEditor(text?: string, style?: WidgetStyle): WidgetNode",
    inputs: ["text", "style"],
    example: 'TextEditor({ key: "notes", text: "", placeholder: "Write a note…" })',
    status: "implemented",
    notes: ["The native renderer persists editor content by stable key or node path; widget source supplies the default text."]
  },
  {
    name: "DateTime",
    kind: "primitive",
    summary: "Native localized date or time display",
    importPath: SDK_PACKAGE,
    signature: "DateTime(value: string, style?: WidgetStyle): WidgetNode",
    inputs: ["value", "style"],
    example: 'DateTime({ value: "2026-08-03T14:30:00Z", mode: "dateTime" })',
    status: "implemented",
    notes: ["The native renderer parses an ISO date-time value and formats it using the local macOS locale."]
  },
  {
    name: "DateTimePicker",
    kind: "primitive",
    summary: "Native editable and persisted date/time picker",
    importPath: SDK_PACKAGE,
    signature: "DateTimePicker(props?: DateTimePickerProps): WidgetNode",
    inputs: ["value", "mode", "style"],
    example: 'DateTimePicker({ key: "deadline", mode: "dateTime" })',
    status: "implemented",
    notes: ["The native renderer owns date/time selection and persists the selected value by stable key or node path."]
  },
  {
    name: "Toggle",
    kind: "primitive",
    summary: "Native interactive checkbox control",
    importPath: SDK_PACKAGE,
    signature: "Toggle(checked: boolean | WidgetStateBinding<boolean>, style?: WidgetStyle): WidgetNode",
    inputs: ["checked", "style"],
    example: "Toggle(false, { color: \"#8be9a8\" })",
    status: "implemented",
    notes: [
      "The native renderer provides a checkbox control.",
      "Pass useWidgetState(key, initial) to persist the checked value in the widget workspace across relaunches.",
      "The host owns persistence and restores the last saved value before rendering."
    ]
  },
  {
    name: "Timer",
    kind: "primitive",
    summary: "Host-owned countdown timer with start, pause, reset, and persisted state",
    importPath: SDK_PACKAGE,
    signature: "Timer(durationSeconds: number, style?: WidgetStyle): WidgetNode",
    inputs: ["durationSeconds", "style"],
    example: "Timer(1500, { color: \"#ffffff\" })",
    status: "implemented",
    notes: ["The native renderer owns timer controls, duration editing, wall-clock recovery, and persistence. Users can enter minutes or MM:SS directly in the widget."]
  },
  {
    name: "TaskList",
    kind: "primitive",
    summary: "Host-owned editable task list with completion, editing, adding, and persistence",
    importPath: SDK_PACKAGE,
    signature: "TaskList(items: WidgetTaskItem[], style?: WidgetStyle): WidgetNode",
    inputs: ["items", "style"],
    example: 'TaskList([{ id: "read", text: "Read chapter 3" }])',
    status: "implemented",
    notes: ["The native renderer owns task editing, completion, adding, removal, reordering, clear-completed, and persistence."]
  },
  {
    name: "Calendar",
    kind: "primitive",
    summary: "Native Calendar View with responsive today, week, and month modes",
    importPath: SDK_PACKAGE,
    signature: "Calendar(props: CalendarProps): WidgetNode",
    inputs: ["source", "collections", "items", "selectedDate", "style"],
    example: 'Calendar({ source: { role: "primary" }, selectedDate: "2026-08-10" })',
    status: "implemented",
    notes: [
      "Use a logical source role for writable local Calendar Items; installed source bindings remain outside portable Widget source.",
      "Alternatively pass literal collections and items for a read-only Calendar View.",
      "The native header uses compact/today, expanded/week, and maximized/month modes and preserves the selected date."
    ]
  },
  {
    name: "List",
    kind: "primitive",
    summary: "Native read-only list of static rows or structured provider rows",
    importPath: SDK_PACKAGE,
    signature: "List(items: WidgetListItem[] | ProviderBinding, style?: WidgetStyle): WidgetNode",
    inputs: ["items", "style"],
    example: 'List(useProvider("reminders.items"), { gap: 8 })',
    status: "implemented",
    notes: ["The native renderer owns row layout and structured provider decoding.", "Provider rows must be structured objects with id, title, optional subtitle, and optional completed fields.", "This slice renders rows natively; dynamic per-row actions are a later action-binding contract."]
  },
  {
    name: "YouTubePlayer",
    kind: "primitive",
    summary: "Native embedded YouTube player with user-controlled playback",
    importPath: SDK_PACKAGE,
    signature: "YouTubePlayer(videoId: string, style?: WidgetStyle): WidgetNode",
    inputs: ["videoId", "allowLinkInput", "autoplay", "controls", "startSeconds", "style"],
    example: 'YouTubePlayer({ videoId: "M7lc1UVf-VE", allowLinkInput: true, controls: true })',
    status: "implemented",
    notes: ["The native renderer owns the isolated WKWebView and official YouTube embed surface.", "The manifest must declare the network capability; source defaults use 11-character YouTube video IDs only.", "The SDK supplies a 480x270 neutral glass surface with a 16-point radius, clipped content, border, and shadow when style fields are omitted; explicit style fields override these defaults.", "Set allowLinkInput to true to expose a native persisted link editor in the widget's hover settings panel for pasted youtube.com or youtu.be links.", "Autoplay is opt-in and may still be restricted by macOS or YouTube playback policy."]
  },
  {
    name: "Visualizer",
    kind: "primitive",
    summary: "Native animated visualizer that reacts to an optional provider without fabricating audio data",
    importPath: SDK_PACKAGE,
    signature: 'Visualizer(props?: { provider?: ProviderBinding; mode?: "bars" | "waveform" | "rings"; tempo?: number; style?: WidgetStyle }): WidgetNode',
    inputs: ["provider", "mode", "tempo", "style"],
    example: 'Visualizer({ provider: useProvider("spotify.playback.isPlaying"), mode: "bars" })',
    status: "implemented",
    notes: ["The native renderer uses a host animation clock and displays an explicit unavailable state when its provider is unavailable.", "Tempo controls visual response rate; it does not claim to change third-party playback speed."]
  },
  {
    name: "Artwork",
    kind: "primitive",
    summary: "Theme-aware artwork composition with a bounded media surface",
    importPath: SDK_PACKAGE,
    signature: "Artwork(source: string | ImageSource, style?: WidgetStyle): WidgetNode",
    inputs: ["source", "style"],
    example: 'Artwork({ kind: "asset", name: "album-art" })',
    status: "implemented",
    notes: ["Artwork composes the native Image primitive with a media role and intentional radius; explicit style fields override the defaults.", "The native renderer resolves the artwork surface and clips it to the declared curve."]
  },
  {
    name: "TransportControls",
    kind: "primitive",
    summary: "Composable native previous, play, pause, and next control row",
    importPath: SDK_PACKAGE,
    signature: "TransportControls(props: TransportControlsProps): WidgetNode",
    inputs: ["previousAction", "playAction", "pauseAction", "nextAction", "style"],
    example: 'TransportControls({ playAction: { type: "invoke", name: "spotify.play" } })',
    status: "implemented",
    notes: ["Controls remain explicit serialized actions and inherit the active Render theme.", "The native renderer supplies the accessible control row and dispatches actions through the host boundary.", "Supply only the operations supported by the provider; unavailable controls remain visibly disabled."]
  },
  {
    name: "Shape",
    kind: "primitive",
    summary: "Rounded shape; the current native host renders it blue",
    importPath: SDK_PACKAGE,
    signature: "Shape(style?: WidgetStyle): WidgetNode",
    inputs: ["style"],
    example: "Shape({ width: 320, height: 180, color: \"#1565c0\" })",
    status: "implemented"
  },
  {
    name: "Icon",
    kind: "primitive",
    summary: "Deterministic SDK-owned icon geometry",
    importPath: SDK_PACKAGE,
    signature: "Icon(name: string, style?: WidgetStyle): WidgetNode",
    inputs: ["name", "style"],
    example: 'Icon("play.fill", { color: "#ffffff" })',
    status: "implemented",
    notes: ["The native renderer uses the complete catalog pinned by lucide-static@1.26.0; inspect SDK_ICON_NAMES for exact names.", "Legacy SF Symbol spellings play.fill, pause.fill, backward.end.fill, and forward.end.fill lower to stable SDK glyphs; unknown names fail render check.", "For custom geometry, declare a local SVG in manifest.assets and render it with Image({ kind: \"asset\", name: \"custom.svg\" }, { tint: \"#ffffff\" })."]
  },
  {
    name: "Image",
    kind: "primitive",
    summary: "Native image surface backed by a source and constrained image options",
    importPath: SDK_PACKAGE,
    signature: "Image(source: string | ImageSource, styleOrOptions?: WidgetStyle | WidgetImageOptions, style?: WidgetStyle): WidgetNode",
    inputs: ["source", "styleOrOptions", "style"],
    example: 'Image({ kind: "asset", name: "album-art" }, { fit: "cover", position: "center" })',
    status: "implemented",
    notes: ["The native renderer resolves bundled asset sources and applies the serializable image options when supported.", "URL and provider sources are deferred until capability-backed providers ship; render check rejects them with an actionable diagnostic."]
  },
  {
    name: "Gradient",
    kind: "primitive",
    summary: "Serializable multi-stop gradient surface around child content",
    importPath: SDK_PACKAGE,
    signature: "Gradient(children: WidgetChildren, stops: WidgetGradientStop[], style?: WidgetStyle): WidgetNode",
    inputs: ["children", "stops", "style"],
    example: 'Gradient([Text("CPU")], [{ color: "#0f172a", position: 0 }, { color: "#2563eb", position: 1 }])',
    status: "implemented",
    notes: ["The runtime validates ordered color stops and keeps the tree serializable.", "The native host renders linear gradients around child content."]
  },
  {
    name: "Texture",
    kind: "primitive",
    summary: "Serializable texture surface from a built-in pattern or asset",
    importPath: SDK_PACKAGE,
    signature: "Texture(source: WidgetTextureSource, style?: WidgetStyle): WidgetNode",
    inputs: ["source", "style"],
    example: 'Texture({ kind: "builtin", name: "grain" })',
    status: "implemented",
    notes: ["Sources are limited to the built-in grain/grid patterns and bundled assets.", "The native host renders built-in textures and explicit unavailable states for missing assets."]
  },
  {
    name: "Clip",
    kind: "primitive",
    summary: "Serializable clipping container for child content",
    importPath: SDK_PACKAGE,
    signature: "Clip(children: WidgetChildren, style?: WidgetStyle): WidgetNode",
    inputs: ["children", "style"],
    example: 'Clip([Image({ kind: "asset", name: "avatar" })], { radius: 24 })',
    status: "implemented",
    notes: ["The runtime validates clip trees through the same native style boundary.", "The native host clips child content to the widget radius."]
  },
  {
    name: "Transform",
    kind: "primitive",
    summary: "Serializable transform container for rotation, scale, and offsets",
    importPath: SDK_PACKAGE,
    signature: "Transform(children: WidgetChildren, transform: WidgetTransform, style?: WidgetStyle): WidgetNode",
    inputs: ["children", "transform", "style"],
    example: 'Transform([Icon("sparkles")], { rotation: -8, scale: 1.1 })',
    status: "implemented",
    notes: ["Transform fields are finite JSON numbers and are validated at render check.", "The native host applies offsets, scale, and rotation."]
  },
  {
    name: "SegmentedProgress",
    kind: "primitive",
    summary: "Serializable determinate progress indicator divided into segments",
    importPath: SDK_PACKAGE,
    signature: "SegmentedProgress(value: number | ProviderBinding | WidgetStateBinding<number>, segments: number, maximum?: number, style?: WidgetStyle): WidgetNode",
    inputs: ["value", "segments", "maximum", "style"],
    example: 'SegmentedProgress(68, 10, 100, { color: "#22c55e" })',
    status: "implemented",
    notes: ["Values use the same explicit provider subscription rules as Progress.", "The native host renders bounded discrete progress segments."]
  },
  {
    name: "Spectrum",
    kind: "primitive",
    summary: "Serializable bounded array of values for spectrum visualization",
    importPath: SDK_PACKAGE,
    signature: "Spectrum(values: number[], maximum?: number, style?: WidgetStyle): WidgetNode",
    inputs: ["values", "maximum", "style"],
    example: "Spectrum([0.2, 0.8, 0.4], 1, { color: \"#a78bfa\" })",
    status: "implemented",
    notes: ["Values are finite numbers bounded by maximum and remain JSON-safe.", "The native host renders finite static spectrum bars; media and Spotify providers remain separate work."]
  },
  {
    name: "Animate",
    kind: "function",
    summary: "Decorates a node with a bounded serializable property animation",
    importPath: SDK_PACKAGE,
    signature: "Animate(node: WidgetNode, animation: WidgetAnimation): WidgetNode",
    inputs: ["node", "animation"],
    example: 'Animate(Icon("sparkles"), { property: "opacity", from: 0.4, to: 1, duration: 600, repeat: "forever", easing: "ease-in-out" })',
    status: "implemented",
    notes: ["Animations contain only JSON-safe numeric fields and an explicit property/easing contract.", "The native host drives animation timing through a host-owned TimelineView clock."]
  },
  {
    name: "Button",
    kind: "primitive",
    summary: "Native interactive control with an explicit serialized action",
    importPath: SDK_PACKAGE,
    signature: "Button(label: string | WidgetNode, action?: WidgetAction, style?: WidgetStyle): WidgetNode",
    inputs: ["label", "action", "style"],
    example: 'Button("Refresh", { type: "invoke", name: "widget.refresh" })',
    status: "implemented",
    notes: ["Actions are descriptors, never executable callbacks, so the tree remains serializable and permission-auditable.", "The native renderer dispatches buttons only through the host action boundary; unsupported operations are denied and logged."]
  },
  {
    name: "Slider",
    kind: "primitive",
    summary: "Native ranged value control backed by optional persistent Widget state",
    importPath: SDK_PACKAGE,
    signature: "Slider(value: number | WidgetStateBinding<number>, maximum?: number, style?: WidgetStyle): WidgetNode",
    inputs: ["value", "minimum", "maximum", "step", "disabled", "style"],
    example: 'Slider({ value: useWidgetState("volume", 38), minimum: 0, maximum: 100, step: 1 })',
    status: "implemented",
    notes: ["The native renderer updates WidgetStateBinding values through the host-owned persistence boundary.", "Range and step failures identify the exact authored field during render check."]
  },
  {
    name: "Countdown",
    kind: "primitive",
    summary: "Native user-selectable countdown with start, pause, and reset controls",
    importPath: SDK_PACKAGE,
    signature: "Countdown(seconds: number | WidgetStateBinding<number>, style?: WidgetStyle): WidgetNode | Countdown({ seconds, minimum?, maximum?, step?, disabled?, style? }): WidgetNode",
    inputs: ["seconds", "minimum", "maximum", "step", "disabled", "style"],
    example: 'Countdown({ seconds: useWidgetState("timerSeconds", 1500), minimum: 60, maximum: 7200, step: 60 })',
    status: "implemented",
    notes: ["The native renderer owns the one-second schedule and built-in start, pause, reset, and duration controls; Widget JavaScript does not poll or execute callbacks.", "A state binding persists the selected duration in seconds, while an active countdown remains host-local runtime state.", "Range and step failures identify the exact authored field during render check."]
  },
  {
    name: "Gauge",
    kind: "primitive",
    summary: "Progress gauge with a maximum",
    importPath: SDK_PACKAGE,
    signature: "Gauge(value: number | ProviderBinding | WidgetStateBinding<number>, maximum: number, style?: WidgetStyle): WidgetNode",
    inputs: ["value", "maximum", "style"],
    example: 'Gauge(useProvider("system.cpu"), 100)',
    status: "implemented",
    notes: ["Provider values must be declared in the manifest subscribe array."]
  },
  {
    name: "Progress",
    kind: "primitive",
    summary: "Native determinate progress indicator",
    importPath: SDK_PACKAGE,
    signature: "Progress(value: number | ProviderBinding | WidgetStateBinding<number>, maximum?: number, style?: WidgetStyle): WidgetNode",
    inputs: ["value", "maximum", "style"],
    example: 'Progress(useProvider("system.cpu"), 100)',
    status: "implemented",
    notes: ["Provider values must be declared in the manifest subscribe array.", "The native renderer supports a determinate native progress indicator."]
  },
  {
    name: "Grid",
    kind: "primitive",
    summary: "Native equal-column layout container",
    importPath: SDK_PACKAGE,
    signature: "Grid(children: WidgetChildren, columns: number, style?: WidgetStyle): WidgetNode",
    inputs: ["children", "columns", "style"],
    example: 'Grid([Text("A"), Text("B")], 2, { gap: 8 })',
    status: "implemented",
    notes: ["Columns must be a positive integer.", "The native renderer uses a native equal-column grid."]
  },
  {
    name: "useProvider",
    kind: "function",
    summary: "Binds a declarative node to a host-owned provider",
    importPath: SDK_PACKAGE,
    signature: "useProvider(name: string): ProviderBinding",
    inputs: ["name"],
    example: 'useProvider("system.cpu")',
    notes: ["The provider name must be present in manifest.subscribe."]
  },
  {
    name: "useWidgetState",
    kind: "function",
    summary: "Binds a widget node to host-owned persistent scalar state",
    importPath: SDK_PACKAGE,
    signature: "useWidgetState<T extends string | number | boolean>(key: string, initial: T): WidgetStateBinding<T>",
    inputs: ["key", "initial"],
    example: 'const completed = useWidgetState("completed", false)',
    status: "implemented",
    notes: [
      "State is scoped to the installed widget workspace and survives relaunches; initial values are strings, numbers, or booleans.",
      "Use the binding with Text, TextField, TextArea, Toggle, Slider, Countdown, Gauge, Progress, or SegmentedProgress; the host owns persistence and widget source never writes files."
    ]
  },
  {
    name: "useTimer",
    kind: "function",
    summary: "Declares a timer binding in the serializable SDK contract",
    importPath: SDK_PACKAGE,
    signature: "useTimer(intervalMs: number): TimerBinding",
    inputs: ["intervalMs"],
    example: "useTimer(1000)",
    notes: ["Timer bindings are part of the contract but are not yet rendered by the native host."]
  },
  {
    name: "jsx",
    kind: "function",
    summary: "Automatic JSX runtime factory that produces a serializable WidgetNode",
    importPath: SDK_PACKAGE,
    signature: "jsx(type: WidgetElementType, props: WidgetComponentProps, key?: string | number): WidgetNode",
    inputs: ["type", "props", "key"],
    example: 'jsx(Text, { children: "CPU" })',
    status: "implemented",
    notes: ["Use the @render/sdk/jsx-runtime entry point for automatic TSX compilation.", "Intrinsic HTML elements are intentionally not supported."]
  },
  {
    name: "jsxs",
    kind: "function",
    summary: "Automatic JSX runtime factory for elements with multiple children",
    importPath: SDK_PACKAGE,
    signature: "jsxs(type: WidgetElementType, props: WidgetComponentProps, key?: string | number): WidgetNode",
    inputs: ["type", "props", "key"],
    example: 'jsxs(Row, { children: [Icon("play.fill"), Text("Play")] })',
    status: "implemented",
    notes: ["Intrinsic HTML elements are intentionally not supported."]
  },
  {
    name: "Fragment",
    kind: "function",
    summary: "JSX grouping component with no DOM or browser semantics",
    importPath: SDK_PACKAGE,
    signature: "Fragment(props: FragmentProps): WidgetNode",
    inputs: ["children"],
    example: "Fragment({ children: [Text(\"A\"), Text(\"B\")] })",
    status: "implemented",
    notes: ["Multiple children are grouped in a native Box because WidgetNode is a single-root contract."]
  },
  {
    name: "widget.refresh",
    kind: "action",
    summary: "Host-owned refresh operation for the active widget",
    importPath: SDK_PACKAGE,
    signature: 'WidgetActionName = "widget.refresh"',
    example: 'Button("Refresh", { type: "invoke", name: "widget.refresh" })',
    status: "implemented",
    notes: ["The native host accepts this descriptor through the explicit action boundary."]
  },
  {
    name: "widget.reload",
    kind: "action",
    summary: "Host-owned reload operation for the active widget",
    importPath: SDK_PACKAGE,
    signature: 'WidgetActionName = "widget.reload"',
    example: 'Button("Reload", { type: "invoke", name: "widget.reload" })',
    status: "implemented",
    notes: ["The native host accepts this descriptor through the explicit action boundary."]
  },
  {
    name: "spotify.play",
    kind: "action",
    summary: "Request the host to resume Spotify playback",
    importPath: SDK_PACKAGE,
    signature: 'WidgetActionName = "spotify.play"',
    example: 'Button("Play", { type: "invoke", name: "spotify.play" })',
    status: "implemented",
    notes: ["Requires the Spotify account scope user-modify-playback-state.", "The host reports authorization, Premium-account, device, rate-limit, and provider errors explicitly."]
  },
  {
    name: "spotify.pause",
    kind: "action",
    summary: "Request the host to pause Spotify playback",
    importPath: SDK_PACKAGE,
    signature: 'WidgetActionName = "spotify.pause"',
    example: 'Button("Pause", { type: "invoke", name: "spotify.pause" })',
    status: "implemented",
    notes: ["Requires the Spotify account scope user-modify-playback-state."]
  },
  {
    name: "spotify.next",
    kind: "action",
    summary: "Request the host to skip to the next Spotify track",
    importPath: SDK_PACKAGE,
    signature: 'WidgetActionName = "spotify.next"',
    example: 'Button("Next", { type: "invoke", name: "spotify.next" })',
    status: "implemented",
    notes: ["Requires the Spotify account scope user-modify-playback-state."]
  },
  {
    name: "spotify.previous",
    kind: "action",
    summary: "Request the host to skip to the previous Spotify track",
    importPath: SDK_PACKAGE,
    signature: 'WidgetActionName = "spotify.previous"',
    example: 'Button("Previous", { type: "invoke", name: "spotify.previous" })',
    status: "implemented",
    notes: ["Requires the Spotify account scope user-modify-playback-state."]
  },
  {
    name: "spotify.set-volume",
    kind: "action",
    summary: "Request the host to set Spotify playback volume from 0 to 100",
    importPath: SDK_PACKAGE,
    signature: 'WidgetActionName = "spotify.set-volume"',
    example: 'Button("Volume", { type: "set", name: "spotify.set-volume", value: 50 })',
    status: "implemented",
    notes: ["Values must be integers from 0 through 100.", "Requires the Spotify account scope user-modify-playback-state."]
  },
  {
    name: "reminders.create",
    kind: "action",
    summary: "Create a macOS Reminder through the host-owned Reminders connector",
    importPath: SDK_PACKAGE,
    signature: 'WidgetActionName = "reminders.create"',
    example: 'Button("Add", { type: "invoke", name: "reminders.create", payload: { title: "Review notes" } })',
    status: "implemented",
    notes: ["Requires a reminders account with the reminders.write scope.", "The host owns EventKit permission and never exposes the event store to widget code."]
  },
  {
    name: "reminders.update",
    kind: "action",
    summary: "Edit a macOS Reminder title, due date, or completion state",
    importPath: SDK_PACKAGE,
    signature: 'WidgetActionName = "reminders.update"',
    example: 'Button("Rename", { type: "invoke", name: "reminders.update", payload: { id: reminderId, title: "Updated" } })',
    status: "implemented",
    notes: ["The payload requires a reminder id and accepts title, dueDate, or completed fields."]
  },
  {
    name: "reminders.complete",
    kind: "action",
    summary: "Complete or reopen a macOS Reminder",
    importPath: SDK_PACKAGE,
    signature: 'WidgetActionName = "reminders.complete"',
    example: 'Button("Done", { type: "invoke", name: "reminders.complete", payload: { id: reminderId, completed: true } })',
    status: "implemented",
    notes: ["The completed field defaults to true when omitted."]
  },
  {
    name: "reminders.delete",
    kind: "action",
    summary: "Delete a macOS Reminder through an explicit host operation",
    importPath: SDK_PACKAGE,
    signature: 'WidgetActionName = "reminders.delete"',
    example: 'Button("Delete", { type: "invoke", name: "reminders.delete", payload: { id: reminderId } })',
    status: "implemented",
    notes: ["Requires a reminders account with the reminders.write scope."]
  },
  {
    name: "WidgetBorder",
    kind: "type",
    summary: "Native border stroke configuration for a widget surface",
    importPath: SDK_PACKAGE,
    signature: "interface WidgetBorder { color?: string; width?: number; radius?: number }",
    fields: ["color", "width", "radius"],
    example: 'const border: WidgetBorder = { color: "#22d3ee", width: 1, radius: 18 }',
    status: "implemented",
    notes: ["radius controls the stroke corner independently; set WidgetStyle.radius as well when the child content must be clipped to the same curve."]
  },
  {
    name: "WidgetShadow",
    kind: "type",
    summary: "Serializable outset, inset, or text shadow",
    importPath: SDK_PACKAGE,
    signature: 'interface WidgetShadow { color?: string; radius?: number; x?: number; y?: number; opacity?: number; kind?: "outset" | "inset" | "text" }',
    fields: ["color", "radius", "x", "y", "opacity", "kind"],
    example: 'const shadow: WidgetShadow = { kind: "text", color: "#000000", radius: 2, y: 1 }',
    status: "implemented",
    notes: ["Shadow is rendered by the native host outside the rounded surface and is not clipped by WidgetStyle.radius."]
  },
  {
    name: "WidgetStyle",
    kind: "style",
    summary: "Serializable native layout, typography, color, surface, and overflow styling",
    importPath: SDK_PACKAGE,
    signature: "interface WidgetStyle { width?: WidgetLength; height?: WidgetLength; minWidth?: WidgetLength; maxWidth?: WidgetLength; minHeight?: WidgetLength; maxHeight?: WidgetLength; aspectRatio?: number; padding?: WidgetSpacing; margin?: WidgetSpacing; gap?: number; alignItems?: WidgetAlignment; justifyContent?: WidgetAlignment; alignSelf?: WidgetAlignment; flexGrow?: number; flexShrink?: number; flexBasis?: WidgetLength; flexWrap?: 'nowrap' | 'wrap'; radius?: number | WidgetCornerRadii; shadow?: WidgetShadow; shadows?: WidgetShadow[]; font?: WidgetFont; overflow?: 'visible' | 'hidden' | 'clip'; interaction?: WidgetInteractionStyle; material?: WidgetMaterial; role?: WidgetSemanticRole; density?: WidgetDensity; tokens?: WidgetStyleToken[] }",
    fields: ["width", "height", "minWidth", "maxWidth", "minHeight", "maxHeight", "aspectRatio", "color", "backgroundColor", "opacity", "padding", "margin", "gap", "alignItems", "justifyContent", "alignSelf", "flexGrow", "flexShrink", "flexBasis", "flexWrap", "radius", "border", "shadow", "shadows", "font", "overflow", "interaction", "material", "role", "density", "tokens"],
    example: 'Text("CPU", { width: { unit: "percent", value: 50 }, padding: { horizontal: 12, vertical: 8 }, font: { size: 14, weight: "semibold", tabularNumbers: true } })',
    status: "implemented",
    notes: [
      "Values are serializable native style fields, not arbitrary CSS declarations.",
      "Legacy numeric, fill, and fit lengths remain supported; auto and tagged percent or fraction lengths add explicit flexible sizing.",
      "Top, right, bottom, and left spacing override the corresponding horizontal or vertical shorthand when both are provided.",
      "The native host must lower every accepted field or report it as unavailable; validation never silently converts unsupported values."
    ]
  },
  {
    name: "WidgetLength",
    kind: "type",
    summary: "Absolute, intrinsic, automatic, percentage, or fractional native length",
    importPath: SDK_PACKAGE,
    signature: 'type WidgetLength = number | "fill" | "fit" | "auto" | { unit: "percent" | "fraction"; value: number }',
    fields: ["number", "fill", "fit", "auto", "percent", "fraction"],
    example: 'const half: WidgetLength = { unit: "percent", value: 50 }',
    status: "implemented",
    notes: ["Percentage values are greater than zero and at most 100; fraction values are greater than zero."]
  },
  {
    name: "WidgetSpacing",
    kind: "type",
    summary: "Uniform or directional native spacing",
    importPath: SDK_PACKAGE,
    signature: "type WidgetSpacing = number | { horizontal?: number; vertical?: number; top?: number; right?: number; bottom?: number; left?: number }",
    fields: ["horizontal", "vertical", "top", "right", "bottom", "left"],
    example: "const padding: WidgetSpacing = { horizontal: 12, vertical: 8, top: 10 }",
    status: "implemented",
    notes: ["Padding values are non-negative; margin values may be finite and negative.", "Top and bottom fall back to vertical, while left and right fall back to horizontal; side-specific values win when both are present."]
  },
  {
    name: "WidgetCornerRadii",
    kind: "type",
    summary: "Independent native radius for each corner",
    importPath: SDK_PACKAGE,
    signature: "interface WidgetCornerRadii { topLeft?: number; topRight?: number; bottomRight?: number; bottomLeft?: number }",
    fields: ["topLeft", "topRight", "bottomRight", "bottomLeft"],
    example: "const radius: WidgetCornerRadii = { topLeft: 16, bottomRight: 16 }",
    status: "implemented",
    notes: ["A numeric WidgetStyle radius remains the compatible uniform shorthand."]
  },
  {
    name: "WidgetFont",
    kind: "type",
    summary: "Native font, line layout, numeral, and truncation styling",
    importPath: SDK_PACKAGE,
    signature: 'interface WidgetFont { family?: string; size?: number; weight?: WidgetFontWeight; monospace?: boolean; leading?: number; tracking?: number; alignment?: "leading" | "center" | "trailing" | "justified"; lineLimit?: number; tabularNumbers?: boolean; truncation?: "head" | "middle" | "tail" | "clip" }',
    fields: ["family", "size", "weight", "monospace", "leading", "tracking", "alignment", "lineLimit", "tabularNumbers", "truncation"],
    example: 'const font: WidgetFont = { size: 14, leading: 18, tracking: 0.2, lineLimit: 2, truncation: "tail" }',
    status: "implemented",
    notes: ["Leading and size are positive; tracking is any finite number; lineLimit is a positive integer."]
  },
  {
    name: "WidgetInteractionStyle",
    kind: "style",
    summary: "Serializable native hover, press, focus, disabled, and cursor appearance",
    importPath: SDK_PACKAGE,
    signature: "interface WidgetInteractionStyle { cursor?: WidgetCursor; hover?: WidgetInteractionAppearance; pressed?: WidgetInteractionAppearance; focus?: WidgetInteractionAppearance; disabled?: WidgetInteractionAppearance }",
    fields: ["cursor", "hover", "pressed", "focus", "disabled"],
    example: 'const interaction: WidgetInteractionStyle = { cursor: "pointer", hover: { opacity: 0.9 }, pressed: { scale: 0.98 } }',
    status: "implemented",
    notes: ["The native renderer resolves appearance states without a Widget JavaScript round trip.", "Interactive state is inherited by descendant Text and Icon nodes so a pressed button can restyle its content."]
  },
  {
    name: "WidgetThemeConfig",
    kind: "type",
    summary: "Declared default and user-selectable Render theme variants",
    importPath: SDK_PACKAGE,
    signature: 'interface WidgetThemeConfig { default: "dark-glass" | "light" | "monochrome" | "retro"; options?: WidgetThemeName[] }',
    fields: ["default", "options"],
    example: 'theme: { default: "dark-glass", options: ["dark-glass", "light", "monochrome"] }',
    status: "implemented",
    notes: [
      "The host persists a user-selected theme locally; source declares the available variants and default only.",
      "A selected runtime theme applies its palette, typography, geometry, borders, surfaces, and texture across the Widget; semantic SDK tokens continue resolving through that theme.",
      "Retro means Vaporwave/Outrun: purple void and surfaces, chrome text, hot magenta and electric cyan accents, monospace terminal typography, angular geometry, colored glow, and subtle CRT scanlines."
    ]
  },
  {
    name: "WidgetThemeName",
    kind: "type",
    summary: "Supported Render semantic theme names",
    importPath: SDK_PACKAGE,
    signature: 'type WidgetThemeName = "dark-glass" | "light" | "monochrome" | "retro"',
    fields: ["dark-glass", "light", "monochrome", "retro"],
    example: 'const theme: WidgetThemeName = "dark-glass"',
    status: "implemented"
  },
  {
    name: "WidgetAction",
    kind: "type",
    summary: "Serializable explicit operation attached to an interactive primitive",
    importPath: SDK_PACKAGE,
    signature: 'type WidgetAction = { type: "invoke"; name: WidgetActionName; payload?: WidgetJsonValue } | { type: "set"; name: WidgetActionName; value: WidgetJsonValue }',
    fields: ["type", "name", "payload or value"],
    example: 'const refresh: WidgetAction = { type: "invoke", name: "widget.refresh" }',
    status: "implemented",
    notes: ["Actions are descriptors and cannot contain executable callbacks."]
  },
  {
    name: "WidgetActionName",
    kind: "type",
    summary: "Supported host action names for the active SDK version",
    importPath: SDK_PACKAGE,
    signature: 'type WidgetActionName = "widget.refresh" | "widget.reload" | "spotify.play" | "spotify.pause" | "spotify.next" | "spotify.previous" | "spotify.set-volume" | "reminders.create" | "reminders.update" | "reminders.complete" | "reminders.delete"',
    fields: ["widget.refresh", "widget.reload", "spotify.play", "spotify.pause", "spotify.next", "spotify.previous", "spotify.set-volume", "reminders.create", "reminders.update", "reminders.complete", "reminders.delete"],
    example: 'const action: WidgetActionName = "widget.refresh"',
    status: "implemented",
    notes: ["Actions are descriptors and never executable callbacks.", "Connector actions require the matching manifest account requirement and host permission."]
  },
  {
    name: "ReminderCreateActionPayload",
    kind: "type",
    summary: "Typed payload for creating a macOS Reminder",
    importPath: SDK_PACKAGE,
    signature: "interface ReminderCreateActionPayload { title: string; listName?: string; dueDate?: string }",
    fields: ["title: string", "listName?: string", "dueDate?: string"],
    example: 'const payload: ReminderCreateActionPayload = { title: "Review notes" }',
    status: "implemented",
    notes: ["dueDate is an ISO date-time string when supplied."]
  },
  {
    name: "ReminderUpdateActionPayload",
    kind: "type",
    summary: "Typed payload for editing a macOS Reminder",
    importPath: SDK_PACKAGE,
    signature: "interface ReminderUpdateActionPayload { id: string; title?: string; dueDate?: string | null; completed?: boolean }",
    fields: ["id: string", "title?: string", "dueDate?: string | null", "completed?: boolean"],
    example: 'const payload: ReminderUpdateActionPayload = { id: reminderId, completed: true }',
    status: "implemented"
  },
  {
    name: "ReminderCompleteActionPayload",
    kind: "type",
    summary: "Typed payload for completing or reopening a macOS Reminder",
    importPath: SDK_PACKAGE,
    signature: "interface ReminderCompleteActionPayload { id: string; completed?: boolean }",
    fields: ["id: string", "completed?: boolean"],
    example: 'const payload: ReminderCompleteActionPayload = { id: reminderId }',
    status: "implemented",
    notes: ["completed defaults to true in the native host."]
  },
  {
    name: "ReminderDeleteActionPayload",
    kind: "type",
    summary: "Typed payload for deleting a macOS Reminder",
    importPath: SDK_PACKAGE,
    signature: "interface ReminderDeleteActionPayload { id: string }",
    fields: ["id: string"],
    example: 'const payload: ReminderDeleteActionPayload = { id: reminderId }',
    status: "implemented"
  },
  {
    name: "ImageSource",
    kind: "type",
    summary: "Explicit image source descriptor for assets, URLs, and providers",
    importPath: SDK_PACKAGE,
    signature: 'type ImageSource = { kind: "asset"; name: string } | { kind: "url"; url: string } | { kind: "provider"; name: string }',
    fields: ["kind", "name or url"],
    example: 'const artwork: ImageSource = { kind: "asset", name: "album-art" }',
    status: "implemented",
    notes: ["URL sources require the network capability and user permission."]
  },
  {
    name: "WidgetImageOptions",
    kind: "type",
    summary: "Constrained fit, repeat, position, and tint options for Image",
    importPath: SDK_PACKAGE,
    signature: 'interface WidgetImageOptions { fit?: "contain" | "cover" | "fill"; repeat?: "none" | "x" | "y" | "both"; position?: "leading" | "center" | "trailing"; tint?: string }',
    fields: ["fit", "repeat", "position", "tint"],
    example: 'const options: WidgetImageOptions = { fit: "cover", repeat: "none", position: "center", tint: "#ffffff" }',
    status: "implemented",
    notes: ["Options are serializable image descriptors rather than arbitrary CSS.", "URL and provider images remain rejected because capability-backed host image loading is not shipped."]
  },
  {
    name: "WidgetGradientStop",
    kind: "type",
    summary: "Serializable color and normalized position in a Gradient",
    importPath: SDK_PACKAGE,
    signature: "interface WidgetGradientStop { color: string; position: number }",
    fields: ["color", "position"],
    example: 'const stop: WidgetGradientStop = { color: "#2563eb", position: 0.5 }',
    status: "implemented",
    notes: ["Positions must be finite numbers from zero through one and stops must be ordered.", "The native host renders these stops as a linear gradient."]
  },
  {
    name: "WidgetTextureSource",
    kind: "type",
    summary: "Built-in grain/grid or bundled asset source for Texture",
    importPath: SDK_PACKAGE,
    signature: 'type WidgetTextureSource = { kind: "builtin"; name: "grain" | "grid" } | { kind: "asset"; name: string }',
    fields: ["kind", "name"],
    example: 'const texture: WidgetTextureSource = { kind: "builtin", name: "grid" }',
    status: "implemented",
    notes: ["Texture sources never embed URLs, providers, browser content, or executable values.", "The native host renders built-in grain/grid patterns and workspace assets."]
  },
  {
    name: "WidgetTransform",
    kind: "type",
    summary: "Serializable rotation, scale, and offset values",
    importPath: SDK_PACKAGE,
    signature: "interface WidgetTransform { rotation?: number; scale?: number; offsetX?: number; offsetY?: number }",
    fields: ["rotation", "scale", "offsetX", "offsetY"],
    example: 'const transform: WidgetTransform = { rotation: 12, scale: 1.05, offsetX: 4 }',
    status: "implemented",
    notes: ["All supplied values must be finite JSON numbers; scale must be positive.", "The native host applies offsets, scale, and rotation."]
  },
  {
    name: "WidgetAnimation",
    kind: "type",
    summary: "Serializable bounded animation descriptor for one visual property",
    importPath: SDK_PACKAGE,
    signature: 'interface WidgetAnimation { property: "opacity" | "rotation" | "scale" | "offsetX" | "offsetY"; from: number; to: number; duration: number; delay?: number; repeat?: number | "forever"; easing?: "linear" | "ease-in" | "ease-out" | "ease-in-out" }',
    fields: ["property", "from", "to", "duration", "delay", "repeat", "easing"],
    example: 'const animation: WidgetAnimation = { property: "rotation", from: -4, to: 4, duration: 800, repeat: "forever", easing: "ease-in-out" }',
    status: "implemented",
    notes: ["Animation descriptors contain no callbacks, dates, promises, or host objects.", "The native host evaluates these descriptors on its animation clock."]
  },
  {
    name: "WidgetNode",
    kind: "type",
    summary: "Serializable declarative tree node returned by SDK primitives",
    importPath: SDK_PACKAGE,
    signature: "interface WidgetNode { kind: WidgetNodeKind; children?: WidgetNode[]; style?: WidgetStyle; ... }",
    fields: [
      'kind: "column" | "row" | "stack" | "box" | "glassPanel" | "mediaCard" | "scrollView" | "spacer" | "divider" | "text" | "textField" | "textArea" | "textEditor" | "dateTime" | "dateTimePicker" | "toggle" | "timer" | "countdown" | "taskList" | "list" | "visualizer" | "youtubePlayer" | "shape" | "icon" | "image" | "button" | "slider" | "gauge" | "progress" | "segmentedProgress" | "spectrum" | "grid" | "gradient" | "texture" | "clip" | "transform"',
      "children?: WidgetNode[]",
      "text?: string",
      "provider?: string",
      "style?: WidgetStyle",
      "value?: number",
      "minimum?: number",
      "maximum?: number",
      "step?: number",
      "orientation?: horizontal | vertical",
      "name?: string",
      "source?: ImageSource | WidgetTextureSource",
      "options?: WidgetImageOptions",
      "stops?: WidgetGradientStop[]",
      "transform?: WidgetTransform",
      "segments?: number",
      "values?: number[]",
      "animation?: WidgetAnimation",
      "action?: WidgetAction",
      "disabled?: boolean",
      "columns?: number",
      "state?: WidgetStateReference",
      "durationSeconds?: number",
      "tasks?: WidgetTaskItem[]",
      "items?: WidgetListItem[]",
      "videoId?: string",
      "allowLinkInput?: boolean",
      "autoplay?: boolean",
      "controls?: boolean",
      "startSeconds?: number",
      "placeholder?: string",
      "dateTime?: string",
      'dateTimeMode?: "date" | "time" | "dateTime"',
      'visualizerMode?: "bars" | "waveform" | "rings"',
      "visualizerTempo?: number"
    ],
    example: 'Column([Text("CPU")])',
    status: "implemented",
    notes: ["Do not return DOM, HTML, CSS, browser objects, or native AppKit values.", "The runtime validates every listed node kind; native host support is called out on each visual entry and unsupported external sources show an explicit unavailable state."]
  },
  {
    name: "WidgetNodeKind",
    kind: "type",
    summary: "Allowed discriminators for declarative widget nodes",
    importPath: SDK_PACKAGE,
    signature: 'type WidgetNodeKind = "column" | "row" | "stack" | "box" | "glassPanel" | "mediaCard" | "scrollView" | "spacer" | "divider" | "text" | "textField" | "textArea" | "textEditor" | "dateTime" | "dateTimePicker" | "toggle" | "timer" | "countdown" | "taskList" | "list" | "visualizer" | "youtubePlayer" | "shape" | "icon" | "image" | "button" | "slider" | "gauge" | "progress" | "segmentedProgress" | "spectrum" | "grid" | "gradient" | "texture" | "clip" | "transform"',
    example: 'const kind: WidgetNodeKind = "box"',
    status: "implemented"
  },
  {
    name: "WidgetManifest",
    kind: "type",
    summary: "Required JSON-compatible metadata for a widget",
    importPath: SDK_PACKAGE,
    signature: "interface WidgetManifest",
    fields: [
      "schemaVersion: 1",
      "name: string",
      "sdkVersion: string",
      "size: { width: number; height: number }",
      "resizable?: boolean",
      'windowShape?: "rectangle" | "circle"',
      'anchor: { corner: "top-left" | "top-right" | "bottom-left" | "bottom-right"; offset: { x: number; y: number } }',
      "adjustable?: WidgetAdjustable",
      'capabilities: Array<"network" | "filesystem.read" | "filesystem.write">',
      "subscribe: string[]",
      "assets?: string[]",
      "fonts?: Array<{ asset: string; family?: string }>",
      "accounts?: WidgetAccountRequirement[]",
      "theme?: WidgetThemeConfig"
    ],
    example: 'widget({ "schemaVersion": 1, "name": "Example", "sdkVersion": "0.1.0", "size": { "width": 320, "height": 180 }, "anchor": { "corner": "top-left", "offset": { "x": 24, "y": 24 } }, "capabilities": [], "subscribe": [], "accounts": [] }, render)',
    notes: ["Keep manifest keys quoted so render check can provide source-oriented diagnostics."]
  },
  {
    name: "WidgetSize",
    kind: "type",
    summary: "Width and height in native points",
    importPath: SDK_PACKAGE,
    signature: "interface WidgetSize { width: number; height: number }",
    fields: ["width", "height"],
    example: "const size: WidgetSize = { width: 280, height: 300 }",
    status: "implemented"
  },
  {
    name: "WidgetResponsiveMode",
    kind: "type",
    summary: "Minimum dimensions for one responsive widget mode",
    importPath: SDK_PACKAGE,
    signature: "interface WidgetResponsiveMode { minWidth: number; minHeight: number }",
    fields: ["minWidth", "minHeight"],
    example: "const compact: WidgetResponsiveMode = { minWidth: 180, minHeight: 180 }",
    status: "implemented"
  },
  {
    name: "WidgetResponsive",
    kind: "type",
    summary: "Declared responsive modes and default mode",
    importPath: SDK_PACKAGE,
    signature: "interface WidgetResponsive { modes: Record<string, WidgetResponsiveMode>; default: string }",
    fields: ["modes", "default"],
    example: 'const responsive: WidgetResponsive = { modes: { compact: { minWidth: 180, minHeight: 180 } }, default: "compact" }',
    status: "implemented"
  },
  {
    name: "WidgetAdjustable",
    kind: "type",
    summary: "Widget-level live resizing and responsive layout contract",
    importPath: SDK_PACKAGE,
    signature: "interface WidgetAdjustable { enabled: boolean; minSize?: WidgetSize; maxSize?: WidgetSize; responsive?: WidgetResponsive }",
    fields: ["enabled", "minSize", "maxSize", "responsive"],
    example: 'const adjustable: WidgetAdjustable = { enabled: true, minSize: { width: 180, height: 180 } }',
    status: "implemented",
    notes: ["The native host owns resize handles, persistence, lock state, and Settings controls."]
  },
  {
    name: "WidgetRenderContext",
    kind: "type",
    summary: "Host-provided responsive mode and current size during rendering",
    importPath: SDK_PACKAGE,
    signature: "interface WidgetRenderContext { mode: string; size?: WidgetSize }",
    fields: ["mode", "size"],
    example: 'const render = ({ mode }: WidgetRenderContext) => mode === "compact" ? compactLayout() : regularLayout()',
    status: "implemented"
  },
  {
    name: "WidgetTaskItem",
    kind: "type",
    summary: "Portable default task row consumed by the host-owned task list",
    importPath: SDK_PACKAGE,
    signature: "interface WidgetTaskItem { id: string; text: string; completed?: boolean }",
    fields: ["id", "text", "completed"],
    example: 'const task: WidgetTaskItem = { id: "read", text: "Read chapter 3" }',
    status: "implemented",
    notes: ["TaskList owns editing, completion, adding, and persistence; widget source supplies defaults."]
  },
  {
    name: "CalendarSourceReference",
    kind: "type",
    summary: "Portable logical role resolved to installed Calendar Collections by the host",
    importPath: SDK_PACKAGE,
    signature: "interface CalendarSourceReference { role: string }",
    fields: ["role"],
    example: 'const source: CalendarSourceReference = { role: "primary" }',
    status: "implemented"
  },
  {
    name: "CalendarCollection",
    kind: "type",
    summary: "Named Calendar Item grouping with source-owned appearance and write availability",
    importPath: SDK_PACKAGE,
    signature: "interface CalendarCollection { id: string; title: string; color: string; allowsWrites?: boolean }",
    fields: ["id", "title", "color", "allowsWrites"],
    example: 'const collection: CalendarCollection = { id: "work", title: "Work", color: "#2563eb" }',
    status: "implemented"
  },
  {
    name: "CalendarSchedule",
    kind: "type",
    summary: "Explicit timed or all-day Calendar Item schedule",
    importPath: SDK_PACKAGE,
    signature: 'type CalendarSchedule = { kind: "timed"; start: string; end: string; timeZone: string } | { kind: "allDay"; startDate: string; endDateExclusive: string }',
    fields: ["kind", "start", "end", "timeZone", "startDate", "endDateExclusive"],
    example: 'const schedule: CalendarSchedule = { kind: "allDay", startDate: "2026-08-10", endDateExclusive: "2026-08-11" }',
    status: "implemented"
  },
  {
    name: "CalendarItem",
    kind: "type",
    summary: "Source-independent Event, Appointment, or Time Block",
    importPath: SDK_PACKAGE,
    signature: "interface CalendarItem { id: string; collectionId: string; kind: CalendarItemKind; title: string; schedule: CalendarSchedule; notes?: string; location?: string; importance?: CalendarImportance; recurrence?: CalendarRecurrenceRule }",
    fields: ["id", "collectionId", "kind", "title", "schedule", "notes", "location", "importance", "recurrence"],
    example: 'const item: CalendarItem = { id: "focus", collectionId: "work", kind: "timeBlock", title: "Focus", schedule: { kind: "timed", start: "2026-08-10T09:00:00Z", end: "2026-08-10T11:00:00Z", timeZone: "UTC" } }',
    status: "implemented"
  },
  {
    name: "CalendarRecurrenceRule",
    kind: "type",
    summary: "Source-owned recurrence rule expanded into concrete occurrences for visible ranges",
    importPath: SDK_PACKAGE,
    signature: 'interface CalendarRecurrenceRule { frequency: "daily" | "weekly" | "monthly" | "yearly"; interval?: number; end?: { kind: "until"; date: string } | { kind: "count"; count: number } }',
    fields: ["frequency", "interval", "end"],
    example: 'const recurrence: CalendarRecurrenceRule = { frequency: "weekly", end: { kind: "count", count: 12 } }',
    status: "implemented",
    notes: ["Calendar Sources expand rules, apply occurrence exceptions and cancellations, and return concrete occurrences for the visible range."]
  },
  {
    name: "WidgetListItem",
    kind: "type",
    summary: "Portable row shape for the generic native List primitive",
    importPath: SDK_PACKAGE,
    signature: "interface WidgetListItem { id: string; title: string; subtitle?: string; completed?: boolean }",
    fields: ["id", "title", "subtitle", "completed"],
    example: 'const row: WidgetListItem = { id: "read", title: "Read chapter 3", subtitle: "Today" }',
    status: "implemented",
    notes: ["The same shape is used by structured provider values such as reminders.items."]
  },
  {
    name: "YouTubePlayerProps",
    kind: "type",
    summary: "Configuration for the native YouTubePlayer primitive",
    importPath: SDK_PACKAGE,
    signature: "interface YouTubePlayerProps { videoId?: string; allowLinkInput?: boolean; autoplay?: boolean; controls?: boolean; startSeconds?: number; style?: WidgetStyle }",
    fields: ["videoId", "allowLinkInput", "autoplay", "controls", "startSeconds", "style"],
    example: 'const player: YouTubePlayerProps = { videoId: "M7lc1UVf-VE", allowLinkInput: true, controls: true }',
    status: "implemented",
    notes: ["Use an 11-character YouTube video ID as the source default, or set allowLinkInput to let the user paste a youtube.com or youtu.be link. Arbitrary URLs and HTML snippets are rejected.", "The native host owns link editing, media sizing, rounded clipping, glass material, border, and shadow behavior."]
  },
  {
    name: "WidgetDateTimeMode",
    kind: "type",
    summary: "Display components supported by date/time primitives",
    importPath: SDK_PACKAGE,
    signature: 'type WidgetDateTimeMode = "date" | "time" | "dateTime"',
    fields: ["date", "time", "dateTime"],
    example: 'const mode: WidgetDateTimeMode = "dateTime"',
    status: "implemented"
  },
  {
    name: "WidgetAccountRequirement",
    kind: "type",
    summary: "Declarative request for a host-managed connector account and exact scopes",
    importPath: SDK_PACKAGE,
    signature: "interface WidgetAccountRequirement { connector: string; scopes: string[] }",
    fields: ["connector", "scopes"],
    example: 'const account: WidgetAccountRequirement = { connector: "spotify", scopes: ["user-read-playback-state"] }',
    status: "implemented",
    notes: ["The host owns authorization and token storage; widget code never receives raw credentials."]
  },
  {
    name: "WidgetAccountState",
    kind: "type",
    summary: "Explicit host-owned account lifecycle state",
    importPath: SDK_PACKAGE,
    signature: 'type WidgetAccountState = "connected" | "needs-authorization" | "denied" | "expired" | "revoked" | "unavailable"',
    fields: ["connected", "needs-authorization", "denied", "expired", "revoked", "unavailable"],
    example: 'const state: WidgetAccountState = "needs-authorization"',
    status: "implemented",
    notes: ["A missing account must leave the widget alive with a clear host-owned connect state."]
  },
  {
    name: "WidgetAccountBinding",
    kind: "type",
    summary: "Opaque reference to a host-managed connector account",
    importPath: SDK_PACKAGE,
    signature: 'interface WidgetAccountBinding { kind: "account"; connector: string }',
    fields: ['kind: "account"', "connector"],
    example: 'const spotify = useAccount("spotify")',
    status: "implemented",
    notes: ["Bindings identify a connector but never contain access or refresh tokens."]
  },
  {
    name: "useAccount",
    kind: "function",
    summary: "Creates an opaque binding to a host-managed connector account",
    importPath: SDK_PACKAGE,
    signature: "useAccount(connector: string): WidgetAccountBinding",
    inputs: ["connector"],
    example: 'useAccount("spotify")',
    status: "implemented",
    notes: ["The connector must also be declared in manifest.accounts with its exact scopes."]
  },
  {
    name: "spotify",
    kind: "connector",
    summary: "Trusted Spotify Web API connector for account identity and playback control",
    importPath: SDK_PACKAGE,
    signature: 'accounts: [{ connector: "spotify", scopes: string[] }]',
    inputs: ["user-read-private", "user-read-playback-state", "user-read-currently-playing", "user-modify-playback-state"],
    example: '"accounts": [{ "connector": "spotify", "scopes": ["user-read-private", "user-read-playback-state", "user-read-currently-playing", "user-modify-playback-state"] }]',
    status: "implemented",
    notes: ["Render owns OAuth, secure credential storage, refresh, and API calls.", "Raw tokens never enter widget.tsx, the worker, the declarative tree, or logs.", "Playback controls require Spotify Premium according to the provider API; unavailable states are explicit."]
  },
  {
    name: "reminders",
    kind: "connector",
    summary: "Trusted macOS EventKit connector for reading and editing Reminders",
    importPath: SDK_PACKAGE,
    signature: 'accounts: [{ connector: "reminders", scopes: ["reminders.read", "reminders.write"] }]',
    inputs: ["reminders.read", "reminders.write"],
    example: '"accounts": [{ "connector": "reminders", "scopes": ["reminders.read", "reminders.write"] }]',
    status: "implemented",
    notes: ["Render requests native macOS Reminders permission only when the widget declares and uses this connector.", "The connector keeps EventKit objects and identifiers in the host; widgets receive redacted provider values and pass opaque ids back in explicit actions."]
  },
  {
    name: "WidgetDefinition",
    kind: "type",
    summary: "Serializable widget manifest and render function pair",
    importPath: SDK_PACKAGE,
    signature: "interface WidgetDefinition { manifest: WidgetManifest; render: (context?: WidgetRenderContext) => WidgetNode }",
    fields: ["manifest: WidgetManifest", "render: (context?: WidgetRenderContext) => WidgetNode"],
    example: 'const definition: WidgetDefinition = widget(manifest, render)'
  },
  {
    name: "ProviderBinding",
    kind: "type",
    summary: "Declarative reference to a host-owned provider",
    importPath: SDK_PACKAGE,
    signature: 'interface ProviderBinding { kind: "provider"; name: string }',
    fields: ['kind: "provider"', "name: string"],
    example: 'const cpu = useProvider("system.cpu")'
  },
  {
    name: "ProviderState",
    kind: "type",
    summary: "Explicit host-provider lifecycle state",
    importPath: SDK_PACKAGE,
    signature: 'type ProviderState = "loading" | "available" | "unavailable"',
    fields: ["loading", "available", "unavailable"],
    example: 'const state: ProviderState = "loading"',
    status: "implemented",
    notes: ["Widgets must render loading and unavailable states explicitly; the host never substitutes fake data."]
  },
  {
    name: "WidgetStateBinding",
    kind: "type",
    summary: "Serializable reference to persistent widget-owned state",
    importPath: SDK_PACKAGE,
    signature: 'interface WidgetStateBinding<T extends string | number | boolean = string | number | boolean> { kind: "state"; key: string; initial: T }',
    fields: ['kind: "state"', "key: string", "initial: WidgetJsonValue"],
    example: 'const theme = useWidgetState("theme", "dark")',
    status: "implemented",
    notes: ["Bindings are declarative references; they do not expose filesystem access or host objects."]
  },
  {
    name: "WidgetStateReference",
    kind: "type",
    summary: "Native tree metadata identifying a persistent state key",
    importPath: SDK_PACKAGE,
    signature: "interface WidgetStateReference { key: string; initial: string | number | boolean }",
    fields: ["key: string", "initial: WidgetJsonValue"],
    example: 'const reference: WidgetStateReference = { key: "completed", initial: false }',
    status: "implemented"
  },
  {
    name: "ProviderValue",
    kind: "type",
    summary: "Serializable host-provider value envelope",
    importPath: SDK_PACKAGE,
    signature: "interface ProviderValue { name: string; state: ProviderState; value?: WidgetJsonValue; message?: string }",
    fields: ["name", "state", "value", "message"],
    example: 'const value: ProviderValue = { name: "spotify.track.title", state: "loading" }',
    status: "implemented",
    notes: ["Available values may be numeric, textual, boolean, or structured JSON; loading and unavailable values carry an actionable message when known.", "Provider payloads are host-owned and never contain credentials."]
  },
  {
    name: "WidgetCapability",
    kind: "type",
    summary: "Narrow capability names that may be declared in a manifest",
    importPath: SDK_PACKAGE,
    signature: 'type WidgetCapability = "network" | "filesystem.read" | "filesystem.write"',
    fields: ["network", "filesystem.read", "filesystem.write"],
    example: 'const capabilities: WidgetCapability[] = ["network"]',
    status: "implemented",
    notes: ["A capability declaration is not consent; ask the user before an operation that needs it."]
  },
  {
    name: "TimerBinding",
    kind: "type",
    summary: "Declarative timer reference",
    importPath: SDK_PACKAGE,
    signature: 'interface TimerBinding { kind: "timer"; intervalMs: number }',
    fields: ['kind: "timer"', "intervalMs: number"],
    example: "const timer = useTimer(1000)"
  },
  {
    name: "system.cpu",
    kind: "provider",
    summary: "Host CPU utilization percentage, sampled once per second",
    importPath: SDK_PACKAGE,
    value: "number | loading | unavailable",
    signature: 'useProvider("system.cpu"): ProviderBinding',
    example: 'Gauge(useProvider("system.cpu"), 100)',
    notes: ['Declare "system.cpu" in the widget manifest subscribe array.', "Render loading and unavailable states explicitly; do not substitute fake values."]
  },
  {
    name: "system.memory",
    kind: "provider",
    summary: "Host memory utilization percentage, sampled once per second",
    importPath: SDK_PACKAGE,
    value: "number | loading | unavailable",
    signature: 'useProvider("system.memory"): ProviderBinding',
    example: 'Gauge(useProvider("system.memory"), 100)',
    notes: ['Declare "system.memory" in the widget manifest subscribe array.', "Render loading and unavailable states explicitly; do not substitute fake values."]
  },
  {
    name: "system.time",
    kind: "provider",
    summary: "Host local time, sampled once per second",
    importPath: SDK_PACKAGE,
    value: "number | loading | unavailable",
    signature: 'useProvider("system.time"): ProviderBinding',
    example: 'Text(useProvider("system.time"))',
    status: "implemented",
    notes: ['Declare "system.time" in the widget manifest subscribe array.', "Text renders the host-local time from the provider value; use a Text node rather than Gauge or Progress.", "Render loading and unavailable states explicitly; do not substitute fake values."]
  },
  {
    name: "spotify.account",
    kind: "provider",
    summary: "Redacted Spotify account connection state",
    importPath: SDK_PACKAGE,
    value: "string | loading | unavailable",
    signature: 'useProvider("spotify.account"): ProviderBinding',
    example: 'Text(useProvider("spotify.account"))',
    status: "implemented",
    notes: ['Declare "spotify.account" in the widget manifest subscribe array.', "The value is a redacted status such as Connected, Connect Spotify, or Authorization expired; raw tokens never appear."]
  },
  {
    name: "spotify.track.title",
    kind: "provider",
    summary: "Currently playing Spotify track title",
    importPath: SDK_PACKAGE,
    value: "string | loading | unavailable",
    signature: 'useProvider("spotify.track.title"): ProviderBinding',
    example: 'Text(useProvider("spotify.track.title"))',
    status: "implemented",
    notes: ['Declare "spotify.track.title" in the widget manifest subscribe array.', "The host returns an explicit unavailable state when no playback is active."]
  },
  {
    name: "spotify.track.artist",
    kind: "provider",
    summary: "Currently playing Spotify artist name",
    importPath: SDK_PACKAGE,
    value: "string | loading | unavailable",
    signature: 'useProvider("spotify.track.artist"): ProviderBinding',
    example: 'Text(useProvider("spotify.track.artist"))',
    status: "implemented",
    notes: ['Declare "spotify.track.artist" in the widget manifest subscribe array.']
  },
  {
    name: "spotify.playback.isPlaying",
    kind: "provider",
    summary: "Whether Spotify playback is currently active",
    importPath: SDK_PACKAGE,
    value: "boolean | loading | unavailable",
    signature: 'useProvider("spotify.playback.isPlaying"): ProviderBinding',
    example: 'Text(useProvider("spotify.playback.isPlaying"))',
    status: "implemented",
    notes: ['Declare "spotify.playback.isPlaying" in the widget manifest subscribe array.']
  },
  {
    name: "spotify.playback.progress",
    kind: "provider",
    summary: "Current Spotify track progress in milliseconds",
    importPath: SDK_PACKAGE,
    value: "number | loading | unavailable",
    signature: 'useProvider("spotify.playback.progress"): ProviderBinding',
    example: 'Progress(useProvider("spotify.playback.progress"), 100)',
    status: "implemented",
    notes: ['Declare "spotify.playback.progress" in the widget manifest subscribe array.', "The first host slice normalizes the displayed progress to the track duration before rendering."]
  },
  {
    name: "spotify.playback.volume",
    kind: "provider",
    summary: "Current Spotify device volume percentage",
    importPath: SDK_PACKAGE,
    value: "number | loading | unavailable",
    signature: 'useProvider("spotify.playback.volume"): ProviderBinding',
    example: 'Progress(useProvider("spotify.playback.volume"), 100)',
    status: "implemented",
    notes: ['Declare "spotify.playback.volume" in the widget manifest subscribe array.', "The value is between 0 and 100 when the provider returns it."]
  },
  {
    name: "reminders.account",
    kind: "provider",
    summary: "Redacted macOS Reminders permission state",
    importPath: SDK_PACKAGE,
    value: "string | loading | unavailable",
    signature: 'useProvider("reminders.account"): ProviderBinding',
    example: 'Text(useProvider("reminders.account"))',
    status: "implemented",
    notes: ['Declare "reminders.account" in the widget manifest subscribe array.', "The value never contains reminder data or EventKit objects."]
  },
  {
    name: "reminders.items",
    kind: "provider",
    summary: "Structured macOS Reminders rows for the generic List primitive",
    importPath: SDK_PACKAGE,
    value: "Array<{ id: string; title: string; subtitle?: string; completed: boolean }> | loading | unavailable",
    signature: 'useProvider("reminders.items"): ProviderBinding',
    example: 'List(useProvider("reminders.items"))',
    status: "implemented",
    notes: ['Declare "reminders.items" in the widget manifest subscribe array.', "The provider never exposes EventKit objects; rows contain opaque IDs and display fields.", "Use reminders.read; dynamic row actions are not part of this slice yet."]
  },
  {
    name: "reminders.incompleteCount",
    kind: "provider",
    summary: "Count of incomplete macOS Reminders visible to the host",
    importPath: SDK_PACKAGE,
    value: "number | loading | unavailable",
    signature: 'useProvider("reminders.incompleteCount"): ProviderBinding',
    example: 'Text(useProvider("reminders.incompleteCount"))',
    status: "implemented",
    notes: ['Declare "reminders.incompleteCount" in the widget manifest subscribe array.', "The count is explicit unavailable when macOS permission is denied."]
  },
  {
    name: "reminders.next.title",
    kind: "provider",
    summary: "Title of the first incomplete macOS Reminder sorted by due date",
    importPath: SDK_PACKAGE,
    value: "string | loading | unavailable",
    signature: 'useProvider("reminders.next.title"): ProviderBinding',
    example: 'Text(useProvider("reminders.next.title"))',
    status: "implemented",
    notes: ['Declare "reminders.next.title" in the widget manifest subscribe array.', "The provider is unavailable when there is no incomplete reminder, rather than inventing a placeholder item."]
  },
  {
    name: "reminders.next.dueDate",
    kind: "provider",
    summary: "ISO due date for the first incomplete macOS Reminder when one exists",
    importPath: SDK_PACKAGE,
    value: "string | loading | unavailable",
    signature: 'useProvider("reminders.next.dueDate"): ProviderBinding',
    example: 'Text(useProvider("reminders.next.dueDate"))',
    status: "implemented",
    notes: ['Declare "reminders.next.dueDate" in the widget manifest subscribe array.', "Reminders without a due date report an explicit unavailable value."]
  },
  {
    name: "network",
    kind: "capability",
    summary: "Permission to access network resources",
    importPath: SDK_PACKAGE,
    signature: 'capabilities: ["network"]',
    example: '"capabilities": ["network"]',
    notes: ["Ask the user for permission before using this capability."]
  },
  {
    name: "filesystem.read",
    kind: "capability",
    summary: "Permission to read files",
    importPath: SDK_PACKAGE,
    signature: 'capabilities: ["filesystem.read"]',
    example: '"capabilities": ["filesystem.read"]',
    notes: ["Ask the user for permission before using this capability."]
  },
  {
    name: "filesystem.write",
    kind: "capability",
    summary: "Permission to write files",
    importPath: SDK_PACKAGE,
    signature: 'capabilities: ["filesystem.write"]',
    example: '"capabilities": ["filesystem.write"]',
    notes: ["Ask the user for permission before using this capability."]
  }
];

const CONTRACT_CATALOG_BY_NAME = new Map<string, (typeof WIDGET_CONTRACT_CATALOG)[number]>(
  WIDGET_CONTRACT_CATALOG.map((item) => [item.name, item])
);
const INVOKE_ACTION_NAMES = WIDGET_CONTRACT_CATALOG
  .filter((item) => item.kind === "action" && "actionKind" in item && item.actionKind === "invoke")
  .map((item) => item.name);
const SET_ACTION_NAMES = WIDGET_CONTRACT_CATALOG
  .filter((item) => item.kind === "action" && "actionKind" in item && item.actionKind === "set")
  .map((item) => item.name);
const CONTRACT_DETAIL_OVERRIDES = new Map<string, Partial<SdkCatalogItem>>([
  ["WidgetNodeKind", literalTypeDetail("WidgetNodeKind", WIDGET_NODE_KINDS)],
  ["WidgetThemeName", literalTypeDetail("WidgetThemeName", WIDGET_THEME_NAMES)],
  ["WidgetActionName", literalTypeDetail("WidgetActionName", WIDGET_ACTION_NAMES)],
  ["WidgetCapability", literalTypeDetail("WidgetCapability", WIDGET_CAPABILITIES)],
  ["WidgetAccountRequirement", {
    signature: `interface WidgetAccountRequirement { connector: ${literalUnion(WIDGET_CONNECTOR_NAMES)}; scopes: string[] }`,
    fields: [`connector: ${literalUnion(WIDGET_CONNECTOR_NAMES)}`, "scopes: string[]"]
  }],
  ["WidgetAccountBinding", {
    signature: `interface WidgetAccountBinding { kind: "account"; connector: ${literalUnion(WIDGET_CONNECTOR_NAMES)} }`,
    fields: ['kind: "account"', `connector: ${literalUnion(WIDGET_CONNECTOR_NAMES)}`]
  }],
  ["useAccount", { signature: `useAccount(connector: ${literalUnion(WIDGET_CONNECTOR_NAMES)}): WidgetAccountBinding` }],
  ["widgetAccountRequirement", { signature: `widgetAccountRequirement(connector: ${literalUnion(WIDGET_CONNECTOR_NAMES)}, scopes: string[]): WidgetAccountRequirement` }],
  ["ProviderBinding", {
    signature: `interface ProviderBinding { kind: "provider"; name: ${literalUnion(WIDGET_PROVIDER_NAMES)} }`,
    fields: ['kind: "provider"', `name: ${literalUnion(WIDGET_PROVIDER_NAMES)}`]
  }],
  ["useProvider", { signature: `useProvider(name: ${literalUnion(WIDGET_PROVIDER_NAMES)}): ProviderBinding` }],
  ["WidgetAction", {
    signature: `type WidgetAction = { type: "invoke"; name: ${literalUnion(INVOKE_ACTION_NAMES)}; payload?: WidgetJsonValue } | { type: "set"; name: ${literalUnion(SET_ACTION_NAMES)}; value: number }`
  }],
  ["WidgetManifest", {
    fields: [
      "schemaVersion: 1",
      "name: string",
      "sdkVersion: string",
      "size: { width: number; height: number }",
      "resizable?: boolean",
      'windowShape?: "rectangle" | "circle"',
      `anchor: { corner: ${literalUnion(WIDGET_ANCHOR_CORNERS)}; offset: { x: number; y: number } }`,
      "adjustable?: WidgetAdjustable",
      `capabilities: Array<${literalUnion(WIDGET_CAPABILITIES)}>`,
      `subscribe: Array<${literalUnion(WIDGET_PROVIDER_NAMES)}>`,
      "assets?: string[]",
      "fonts?: Array<{ asset: string; family?: string }>",
      "accounts?: WidgetAccountRequirement[]",
      "theme?: WidgetThemeConfig"
    ]
  }]
]);
const catalogDetailNames = new Set<string>(SDK_CATALOG_DETAILS.map((item) => item.name));
const SDK_CATALOG: SdkCatalogItem[] = [
  ...SDK_CATALOG_DETAILS.map((item) => {
    const contractItem = CONTRACT_CATALOG_BY_NAME.get(item.name);
    const override = CONTRACT_DETAIL_OVERRIDES.get(item.name);
    if (!contractItem) return { ...item, ...override };
    const wireName = "wireName" in contractItem ? contractItem.wireName : undefined;
    return { ...item, ...override, name: contractItem.name, wireName, kind: contractItem.kind, summary: contractItem.summary };
  }),
  ...WIDGET_CONTRACT_CATALOG
    .filter((item) => !catalogDetailNames.has(item.name))
    .map((item) => {
      const wireName = "wireName" in item ? item.wireName : undefined;
      return {
        name: item.name,
        wireName,
        kind: item.kind,
        summary: item.summary,
        importPath: SDK_PACKAGE,
        example: wireName ? `${item.name}({})` : item.name,
        status: "contract-only" as const
      };
    })
];

export function listSdkCatalog(): SdkCatalogItem[] {
  return SDK_CATALOG.map(cloneItem);
}

export function describeSdkCatalog(name: string): SdkCatalogItem | null {
  const item = SDK_CATALOG.find((candidate) => candidate.name === name);
  return item === undefined ? null : cloneItem(item);
}

function cloneItem(item: SdkCatalogItem): SdkCatalogItem {
  return JSON.parse(JSON.stringify(item));
}

function literalTypeDetail(name: string, values: readonly string[]): Partial<SdkCatalogItem> {
  return { signature: `type ${name} = ${literalUnion(values)}`, fields: [...values] };
}

function literalUnion(values: readonly string[]): string {
  return values.map((value) => JSON.stringify(value)).join(" | ");
}
