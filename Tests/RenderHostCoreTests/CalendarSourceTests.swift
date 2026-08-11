#if canImport(XCTest)
import Foundation
import XCTest
@testable import RenderHostCore
@testable import RenderHost

final class CalendarSourceTests: XCTestCase {
    func testLocalSourceConfirmsMutationsAndSharesItemsAcrossInstances() throws {
        let url = temporaryStoreURL()
        defer { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
        let source = LocalCalendarSource(fileURL: url)
        let collection = CalendarCollection(id: "work", title: "Work", color: "#2563eb")
        try source.saveCollection(collection)
        let item = CalendarItem(
            id: "focus",
            collectionId: collection.id,
            kind: .timeBlock,
            title: "Focus",
            schedule: .timed(
                start: "2026-08-10T09:00:00-05:00",
                end: "2026-08-10T11:00:00-05:00",
                timeZone: "America/Chicago"
            ),
            importance: .high
        )

        let created = try source.perform(.create(item))
        XCTAssertEqual(created, item)

        let secondSource = LocalCalendarSource(fileURL: url)
        let interval = DateInterval(
            start: try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-08-10T00:00:00Z")),
            end: try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-08-11T00:00:00Z"))
        )
        let occurrence = try XCTUnwrap(secondSource.occurrences(in: interval, collectionIDs: [collection.id]).first)
        XCTAssertEqual(occurrence.title, item.title)

        let updated = CalendarItem(
            id: item.id,
            collectionId: item.collectionId,
            kind: .timeBlock,
            title: "Deep focus",
            schedule: item.schedule,
            importance: .normal
        )
        let target = CalendarMutationTarget(itemID: item.id, originalStart: occurrence.originalStart, scope: .series)
        XCTAssertEqual(try secondSource.perform(.update(updated, target: target)), updated)
        XCTAssertEqual(try secondSource.perform(.delete(target)), updated)
        XCTAssertTrue(LocalCalendarSource(fileURL: url).occurrences(in: interval, collectionIDs: [collection.id]).isEmpty)
    }

    func testRangeReadUsesExclusiveAllDayEndAndCollectionFilter() throws {
        let url = temporaryStoreURL()
        defer { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
        let source = LocalCalendarSource(fileURL: url)
        try source.saveCollection(CalendarCollection(id: "college", title: "College", color: "#7c3aed"))
        try source.saveCollection(CalendarCollection(id: "work", title: "Work", color: "#2563eb"))
        _ = try source.perform(.create(CalendarItem(
            id: "break",
            collectionId: "college",
            kind: .event,
            title: "Break",
            schedule: .allDay(startDate: "2026-08-10", endDateExclusive: "2026-08-12")
        )))
        _ = try source.perform(.create(CalendarItem(
            id: "standup",
            collectionId: "work",
            kind: .appointment,
            title: "Standup",
            schedule: .timed(start: "2026-08-12T14:00:00Z", end: "2026-08-12T14:30:00Z", timeZone: "UTC")
        )))

        let august11 = DateInterval(
            start: try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-08-11T00:00:00Z")),
            end: try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-08-12T00:00:00Z"))
        )
        let august12 = DateInterval(
            start: august11.end,
            end: try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-08-13T00:00:00Z"))
        )

        XCTAssertEqual(source.occurrences(in: august11, collectionIDs: ["college"]).map(\.id), ["break"])
        XCTAssertTrue(source.occurrences(in: august12, collectionIDs: ["college"]).isEmpty)
        XCTAssertEqual(source.occurrences(in: august12, collectionIDs: ["work"]).map(\.id), ["standup"])
    }

    func testSourceAdvertisesWritesAndRejectsItemsOutsideWritableCollections() throws {
        let url = temporaryStoreURL()
        defer { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
        let source = LocalCalendarSource(fileURL: url)

        XCTAssertEqual(source.capabilities, CalendarSourceCapabilities(read: true, create: true, update: true, delete: true))
        XCTAssertThrowsError(try source.perform(.create(CalendarItem(
            id: "missing",
            collectionId: "missing",
            kind: .event,
            title: "Missing",
            schedule: .allDay(startDate: "2026-08-10", endDateExclusive: "2026-08-11")
        )))) { error in
            XCTAssertEqual(error.localizedDescription, "Calendar collection 'missing' is unavailable; choose a writable collection and try again")
        }
    }

    func testSourceRejectsRecurrenceEndingBeforeSeriesStarts() throws {
        let url = temporaryStoreURL()
        defer { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
        let source = LocalCalendarSource(fileURL: url)

        XCTAssertThrowsError(try source.perform(.create(CalendarItem(
            id: "invalid-series",
            collectionId: "personal",
            kind: .event,
            title: "Invalid series",
            schedule: .allDay(startDate: "2026-08-10", endDateExclusive: "2026-08-11"),
            recurrence: CalendarRecurrenceRule(frequency: .daily, end: .until(date: "2026-08-09"))
        )))) { error in
            XCTAssertEqual(
                error.localizedDescription,
                "Calendar Item is invalid: recurrence until date must be on or after the first scheduled date"
            )
        }
    }

    func testSourceExpandsSeriesAndPersistsOccurrenceExceptionsAndCancellations() throws {
        let url = temporaryStoreURL()
        defer { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
        let source = LocalCalendarSource(fileURL: url)
        try source.saveCollection(CalendarCollection(id: "college", title: "College", color: "#7c3aed"))
        let series = CalendarItem(
            id: "lecture",
            collectionId: "college",
            kind: .event,
            title: "Lecture",
            schedule: .timed(start: "2026-08-03T14:00:00Z", end: "2026-08-03T15:00:00Z", timeZone: "UTC"),
            recurrence: CalendarRecurrenceRule(frequency: .weekly, end: .count(3))
        )
        _ = try source.perform(.create(series))
        let interval = DateInterval(
            start: try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-08-01T00:00:00Z")),
            end: try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-08-31T00:00:00Z"))
        )
        let original = source.occurrences(in: interval, collectionIDs: ["college"])
        XCTAssertEqual(original.count, 3)

        let second = original[1]
        let replacement = CalendarItem(
            id: series.id,
            collectionId: series.collectionId,
            kind: series.kind,
            title: "Guest lecture",
            schedule: second.schedule
        )
        let occurrenceTarget = CalendarMutationTarget(itemID: series.id, originalStart: second.originalStart, scope: .occurrence)
        _ = try source.perform(.update(replacement, target: occurrenceTarget))
        XCTAssertEqual(LocalCalendarSource(fileURL: url).occurrences(in: interval, collectionIDs: ["college"])[1].title, "Guest lecture")

        _ = try source.perform(.delete(occurrenceTarget))
        XCTAssertEqual(LocalCalendarSource(fileURL: url).occurrences(in: interval, collectionIDs: ["college"]).count, 2)
    }

    func testExpansionIncludesEveryLongOccurrenceOverlappingRange() throws {
        var calendar = Foundation.Calendar(identifier: .gregorian)
        calendar.timeZone = try XCTUnwrap(TimeZone(identifier: "UTC"))
        let item = CalendarItem(
            id: "retreat",
            collectionId: "personal",
            kind: .event,
            title: "Retreat",
            schedule: .allDay(startDate: "2026-08-01", endDateExclusive: "2026-08-05"),
            recurrence: CalendarRecurrenceRule(frequency: .daily)
        )
        let interval = DateInterval(
            start: try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-08-10T00:00:00Z")),
            end: try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-08-11T00:00:00Z"))
        )

        let occurrences = CalendarOccurrenceExpansion.occurrences(for: item, in: interval, calendar: calendar)

        XCTAssertEqual(occurrences.count, 4)
        XCTAssertEqual(occurrences.map(\.originalStart), ["2026-08-07", "2026-08-08", "2026-08-09", "2026-08-10"])
    }

    func testOccurrenceOverrideRespectsReplacementCollectionFilter() throws {
        let url = temporaryStoreURL()
        defer { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
        let source = LocalCalendarSource(fileURL: url)
        try source.saveCollection(CalendarCollection(id: "college", title: "College", color: "#7c3aed"))
        try source.saveCollection(CalendarCollection(id: "work", title: "Work", color: "#2563eb"))
        let series = CalendarItem(
            id: "lecture",
            collectionId: "college",
            kind: .event,
            title: "Lecture",
            schedule: .allDay(startDate: "2026-08-10", endDateExclusive: "2026-08-11"),
            recurrence: CalendarRecurrenceRule(frequency: .daily, end: .count(2))
        )
        _ = try source.perform(.create(series))
        let interval = DateInterval(
            start: try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-08-10T00:00:00Z")),
            end: try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-08-12T00:00:00Z"))
        )
        let second = try XCTUnwrap(source.occurrences(in: interval, collectionIDs: ["college"]).last)
        let replacement = CalendarItem(
            id: series.id,
            collectionId: "work",
            kind: series.kind,
            title: "Work lecture",
            schedule: second.schedule
        )
        let target = CalendarMutationTarget(itemID: series.id, originalStart: second.originalStart, scope: .occurrence)
        _ = try source.perform(.update(replacement, target: target))

        XCTAssertEqual(source.occurrences(in: interval, collectionIDs: ["college"]).map(\.originalStart), ["2026-08-10"])
        XCTAssertEqual(source.occurrences(in: interval, collectionIDs: ["work"]).map(\.originalStart), ["2026-08-11"])
    }

    func testNavigationMovesByModeAndKeepsSelectedDateAcrossIntervals() throws {
        var calendar = Foundation.Calendar(identifier: .gregorian)
        calendar.timeZone = try XCTUnwrap(TimeZone(identifier: "America/Chicago"))
        let selected = try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-08-10T17:30:00Z"))

        let nextWeek = CalendarDateNavigation.moved(selected, direction: 1, mode: .expanded, calendar: calendar)
        XCTAssertEqual(calendar.dateComponents([.year, .month, .day], from: nextWeek), DateComponents(year: 2026, month: 8, day: 17))
        let month = CalendarDateNavigation.visibleInterval(containing: selected, mode: .maximized, calendar: calendar)
        XCTAssertTrue(month.contains(selected))
        XCTAssertTrue(month.contains(try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-07-26T17:30:00Z"))))
        XCTAssertTrue(month.contains(try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-09-05T17:30:00Z"))))
        XCTAssertEqual(calendar.dateComponents([.year, .month, .day], from: selected), DateComponents(year: 2026, month: 8, day: 10))
    }

    func testResponsiveDefaultsSelectMeasuredCalendarLayouts() {
        XCTAssertEqual(CalendarResponsiveModeDefaults.mode(width: 300, height: 300), .compact)
        XCTAssertEqual(CalendarResponsiveModeDefaults.mode(width: 620, height: 360), .expanded)
        XCTAssertEqual(CalendarResponsiveModeDefaults.mode(width: 720, height: 520), .maximized)
        XCTAssertEqual(CalendarResponsiveModeDefaults.minimumSize(for: .compact).width, 300)
        XCTAssertEqual(CalendarResponsiveModeDefaults.minimumSize(for: .expanded).width, 620)
        XCTAssertEqual(CalendarResponsiveModeDefaults.minimumSize(for: .maximized).width, 720)
    }

    private func temporaryStoreURL() -> URL {
        FileManager.default.temporaryDirectory
            .appendingPathComponent("render-calendar-\(UUID().uuidString)")
            .appendingPathComponent("local-calendar.json")
    }
}
#endif
