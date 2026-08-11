import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const treeView = readFileSync(new URL("../Sources/RenderHost/WidgetTreeView.swift", import.meta.url), "utf8");
const calendarView = readFileSync(new URL("../Sources/RenderHost/WidgetCalendarView.swift", import.meta.url), "utf8");
const hostSession = readFileSync(new URL("../Sources/RenderHost/WidgetHostSession.swift", import.meta.url), "utf8");
const calendarSource = readFileSync(new URL("../Sources/RenderHost/LocalCalendarSource.swift", import.meta.url), "utf8");
const calendarContracts = readFileSync(new URL("../Sources/RenderHostCore/CalendarContracts.swift", import.meta.url), "utf8");

test("native renderer owns calendar source, bindings, and Calendar View", () => {
  assert.match(hostSession, /let calendarSource: AnyCalendarSource/);
  assert.match(hostSession, /AnyCalendarSource\(LocalCalendarSource\(\)\)/);
  assert.match(hostSession, /let calendarBindings: CalendarSourceBindingStore/);
  assert.match(treeView, /case "calendar":/);
  assert.match(treeView, /WidgetCalendarView\(/);
});

test("Calendar View provides native navigation, responsive modes, and confirmed editing", () => {
  assert.match(calendarView, /DatePicker\("Selected date"/);
  assert.match(calendarView, /CalendarViewMode\.allCases/);
  assert.match(calendarView, /CalendarDateNavigation\.moved/);
  assert.match(calendarView, /CalendarDateNavigation\.visibleInterval/);
  assert.match(calendarView, /source\.perform\(intent\)/);
  assert.match(calendarView, /CalendarItemEditor/);
  assert.match(calendarView, /Conflict/);
  assert.match(calendarView, /CalendarMutationScope/);
  assert.match(calendarView, /DispatchQueue\.main\.async/);
  assert.match(calendarView, /recurrenceInterval/);
  assert.match(calendarView, /CalendarRecurrenceEndMode/);
  assert.match(calendarView, /@AppStorage private var calendarAppearance/);
  assert.match(treeView, /appearanceStorageKey: calendarAppearanceStorageKey/);
  assert.match(calendarView, /toggleAppearance/);
  assert.match(calendarView, /onChange\(of: configurationID\)/);
  assert.match(calendarView, /source\.capabilities\.delete/);
  assert.match(calendarView, /fractionalISOFormatter/);
  assert.match(calendarView, /conflictingItemIDs = conflictIDs/);
  assert.match(calendarSource, /AnyCalendarSource/);
  assert.match(calendarSource, /DistributedNotificationCenter\.default\(\)/);
  assert.match(calendarSource, /func saveCollectionIDs\([^)]*\) throws/);
  assert.match(calendarContracts, /CalendarOccurrenceExpansion/);
  assert.match(calendarContracts, /CalendarResponsiveModeDefaults/);
  assert.match(hostSession, /containsCalendar: Self\.containsCalendar\(initialTree\)/);
});
