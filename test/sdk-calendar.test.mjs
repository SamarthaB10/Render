import assert from "node:assert/strict";
import test from "node:test";

import { buildRuntimeTree } from "../src/runtime.mjs";
import { validateContractDefinition } from "../src/widget-contract.mjs";

test("Calendar serializes source-bound and literal read-only views", async () => {
  const sdk = await import("../packages/sdk/src/index.ts");

  assert.deepEqual(sdk.Calendar({
    source: { role: "primary" },
    selectedDate: "2026-08-10",
    style: { width: "fill", height: "fill" }
  }), {
    kind: "calendar",
    calendarSource: { role: "primary" },
    selectedDate: "2026-08-10",
    style: { width: "fill", height: "fill" }
  });

  assert.deepEqual(sdk.Calendar({
    collections: [
      { id: "college", title: "College", color: "#2563eb", allowsWrites: false }
    ],
    items: [
      {
        id: "lecture",
        collectionId: "college",
        kind: "event",
        title: "Physics lecture",
        schedule: {
          kind: "timed",
          start: "2026-08-10T14:00:00-05:00",
          end: "2026-08-10T15:00:00-05:00",
          timeZone: "America/Chicago"
        },
        importance: "high",
        recurrence: { frequency: "weekly", end: { kind: "count", count: 12 } }
      }
    ]
  }), {
    kind: "calendar",
    calendarCollections: [
      { id: "college", title: "College", color: "#2563eb", allowsWrites: false }
    ],
    calendarItems: [
      {
        id: "lecture",
        collectionId: "college",
        kind: "event",
        title: "Physics lecture",
        schedule: {
          kind: "timed",
          start: "2026-08-10T14:00:00-05:00",
          end: "2026-08-10T15:00:00-05:00",
          timeZone: "America/Chicago"
        },
        importance: "high",
        recurrence: { frequency: "weekly", end: { kind: "count", count: 12 } }
      }
    ]
  });
});

test("Calendar and its domain types are agent-discoverable", async () => {
  const sdk = await import("../packages/sdk/src/index.ts");
  for (const name of ["Calendar", "CalendarSourceReference", "CalendarCollection", "CalendarSchedule", "CalendarItem", "CalendarRecurrenceRule"]) {
    const item = sdk.describeSdkCatalog(name);
    assert.equal(item?.status, "implemented", `${name} should be implemented in the SDK catalog`);
    assert.equal(item?.importPath, "@render/sdk");
  }
  assert.match(sdk.describeSdkCatalog("Calendar").notes.join(" "), /selected date/i);
});

test("calendar contract accepts timed and all-day schedules", () => {
  assert.deepEqual(validateContractDefinition("CalendarItem", {
    id: "focus",
    collectionId: "work",
    kind: "timeBlock",
    title: "Focus",
    schedule: {
      kind: "timed",
      start: "2026-08-10T09:00:00Z",
      end: "2026-08-10T11:00:00Z",
      timeZone: "UTC"
    },
    recurrence: { frequency: "monthly", interval: 2, end: { kind: "until", date: "2027-08-10" } }
  }), []);
  assert.deepEqual(validateContractDefinition("CalendarItem", {
    id: "holiday",
    collectionId: "personal",
    kind: "event",
    title: "Holiday",
    schedule: {
      kind: "allDay",
      startDate: "2026-08-10",
      endDateExclusive: "2026-08-12"
    }
  }), []);
});

test("runtime rejects an invalid calendar source and schedule with actionable paths", () => {
  const source = `
    import { Calendar, widget } from "@render/sdk";
    export default widget({
      "schemaVersion": 1,
      "name": "Calendar validation",
      "sdkVersion": "0.1.0",
      "size": { "width": 320, "height": 320 },
      "anchor": { "corner": "top-left", "offset": { "x": 0, "y": 0 } },
      "capabilities": [],
      "subscribe": []
    }, () => Calendar({
      collections: [{ id: "work", title: "Work", color: "#2563eb" }],
      items: [{
        id: "focus",
        collectionId: "work",
        kind: "timeBlock",
        title: "Focus",
        schedule: { kind: "timed", start: "2026-08-10T11:00:00Z", end: "2026-08-10T09:00:00Z", timeZone: "UTC" }
      }]
    }));
  `;

  assert.throws(
    () => buildRuntimeTree(source),
    /root\.calendarItems\[0\]\.schedule\.end: timed schedule end must be after start/
  );

  const sourceAndLiterals = source.replace(
    "collections: [{ id: \"work\"",
    "source: { role: \"primary\" }, collections: [{ id: \"work\""
  ).replace(
    "start: \"2026-08-10T11:00:00Z\", end: \"2026-08-10T09:00:00Z\"",
    "start: \"2026-08-10T09:00:00Z\", end: \"2026-08-10T11:00:00Z\""
  );
  assert.throws(
    () => buildRuntimeTree(sourceAndLiterals),
    /root: calendar nodes must use either a source role or literal collections and items, not both/
  );
});

test("calendar contract validates real calendar dates", () => {
  assert.deepEqual(
    validateContractDefinition("CalendarSchedule", {
      kind: "allDay",
      startDate: "2026-02-30",
      endDateExclusive: "2026-03-02"
    }),
    [{ path: "root.startDate", message: "must be an ISO calendar date" }]
  );
  assert.deepEqual(
    validateContractDefinition("CalendarRecurrenceRule", {
      frequency: "weekly",
      end: { kind: "until", date: "2026-02-30" }
    }),
    [{ path: "root.end.date", message: "must be an ISO calendar date" }]
  );
});

test("calendar rejects recurrence ending before the first scheduled date", () => {
  const source = `
    import { Calendar, widget } from "@render/sdk";
    export default widget({
      "schemaVersion": 1,
      "name": "Invalid Calendar recurrence",
      "sdkVersion": "0.1.0",
      "size": { "width": 720, "height": 520 },
      "anchor": { "corner": "top-left", "offset": { "x": 0, "y": 0 } },
      "capabilities": [],
      "subscribe": []
    }, () => Calendar({
      collections: [{ id: "work", title: "Work", color: "#0a84ff" }],
      items: [{
        id: "series",
        collectionId: "work",
        kind: "event",
        title: "Series",
        schedule: { kind: "allDay", startDate: "2026-08-10", endDateExclusive: "2026-08-11" },
        recurrence: { frequency: "daily", end: { kind: "until", date: "2026-08-09" } }
      }]
    }));
  `;
  assert.throws(
    () => buildRuntimeTree(source),
    /root\.calendarItems\[0\]\.recurrence\.end\.date: calendar recurrence until date must be on or after the first scheduled date/
  );
});
