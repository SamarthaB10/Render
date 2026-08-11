import { Calendar, widget } from "@render/sdk";

export default widget({
  "schemaVersion": 1,
  "name": "Calendar Performance Fixture",
  "sdkVersion": "0.1.0",
  "size": { "width": 720, "height": 520 },
  "anchor": { "corner": "top-left", "offset": { "x": 24, "y": 24 } },
  "adjustable": { "enabled": true },
  "capabilities": [],
  "subscribe": []
}, () => Calendar({
  selectedDate: "2026-08-10",
  collections: [
    { id: "college", title: "College", color: "#bf5af2" },
    { id: "personal", title: "Personal", color: "#30d158" },
    { id: "work", title: "Work", color: "#0a84ff" }
  ],
  items: [
    {
      id: "lecture",
      collectionId: "college",
      kind: "event",
      title: "Physics lecture",
      schedule: { kind: "timed", start: "2026-08-10T14:00:00.123-05:00", end: "2026-08-10T15:00:00.123-05:00", timeZone: "America/Chicago" },
      recurrence: { frequency: "weekly", end: { kind: "count", count: 4 } }
    },
    {
      id: "office-hours",
      collectionId: "college",
      kind: "appointment",
      title: "Office hours",
      schedule: { kind: "timed", start: "2026-08-10T14:30:00-05:00", end: "2026-08-10T15:30:00-05:00", timeZone: "America/Chicago" },
      importance: "high"
    },
    {
      id: "focus",
      collectionId: "work",
      kind: "timeBlock",
      title: "Focus block",
      schedule: { kind: "timed", start: "2026-08-11T09:00:00-05:00", end: "2026-08-11T11:30:00-05:00", timeZone: "America/Chicago" }
    },
    {
      id: "review",
      collectionId: "work",
      kind: "appointment",
      title: "Design review",
      schedule: { kind: "timed", start: "2026-08-12T13:00:00-05:00", end: "2026-08-12T14:00:00-05:00", timeZone: "America/Chicago" }
    },
    {
      id: "dinner",
      collectionId: "personal",
      kind: "appointment",
      title: "Dinner",
      schedule: { kind: "timed", start: "2026-08-13T18:30:00-05:00", end: "2026-08-13T20:00:00-05:00", timeZone: "America/Chicago" }
    },
    {
      id: "break",
      collectionId: "college",
      kind: "event",
      title: "Midterm break",
      schedule: { kind: "allDay", startDate: "2026-08-17", endDateExclusive: "2026-08-20" }
    },
    {
      id: "birthday",
      collectionId: "personal",
      kind: "event",
      title: "Birthday",
      schedule: { kind: "allDay", startDate: "2026-08-22", endDateExclusive: "2026-08-23" }
    },
    {
      id: "planning",
      collectionId: "work",
      kind: "timeBlock",
      title: "Monthly planning",
      schedule: { kind: "timed", start: "2026-08-28T10:00:00-05:00", end: "2026-08-28T12:00:00-05:00", timeZone: "America/Chicago" }
    }
  ],
  style: { width: "fill", height: "fill", padding: 12 }
}));
