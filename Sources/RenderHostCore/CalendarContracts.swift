import Foundation

public struct CalendarSourceReference: Codable, Equatable, Sendable {
    public let role: String

    public init(role: String) {
        self.role = role
    }
}

public struct CalendarCollection: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let title: String
    public let color: String
    public let allowsWrites: Bool

    public init(id: String, title: String, color: String, allowsWrites: Bool = true) {
        self.id = id
        self.title = title
        self.color = color
        self.allowsWrites = allowsWrites
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(String.self, forKey: .id)
        title = try container.decode(String.self, forKey: .title)
        color = try container.decode(String.self, forKey: .color)
        allowsWrites = try container.decodeIfPresent(Bool.self, forKey: .allowsWrites) ?? true
    }

    private enum CodingKeys: String, CodingKey { case id, title, color, allowsWrites }
}

public enum CalendarItemKind: String, Codable, CaseIterable, Sendable {
    case event
    case appointment
    case timeBlock
}

public enum CalendarImportance: String, Codable, CaseIterable, Sendable {
    case low
    case normal
    case high
}

public enum CalendarRecurrenceFrequency: String, Codable, CaseIterable, Sendable {
    case daily
    case weekly
    case monthly
    case yearly
}

public enum CalendarRecurrenceEnd: Codable, Equatable, Sendable {
    case until(date: String)
    case count(Int)

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        switch try container.decode(String.self, forKey: .kind) {
        case "until": self = .until(date: try container.decode(String.self, forKey: .date))
        case "count": self = .count(try container.decode(Int.self, forKey: .count))
        default:
            throw DecodingError.dataCorruptedError(
                forKey: .kind,
                in: container,
                debugDescription: "calendar recurrence end kind must be until or count"
            )
        }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case .until(let date):
            try container.encode("until", forKey: .kind)
            try container.encode(date, forKey: .date)
        case .count(let count):
            try container.encode("count", forKey: .kind)
            try container.encode(count, forKey: .count)
        }
    }

    private enum CodingKeys: String, CodingKey { case kind, date, count }
}

public struct CalendarRecurrenceRule: Codable, Equatable, Sendable {
    public let frequency: CalendarRecurrenceFrequency
    public let interval: Int
    public let end: CalendarRecurrenceEnd?

    public init(frequency: CalendarRecurrenceFrequency, interval: Int = 1, end: CalendarRecurrenceEnd? = nil) {
        self.frequency = frequency
        self.interval = interval
        self.end = end
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        frequency = try container.decode(CalendarRecurrenceFrequency.self, forKey: .frequency)
        interval = try container.decodeIfPresent(Int.self, forKey: .interval) ?? 1
        end = try container.decodeIfPresent(CalendarRecurrenceEnd.self, forKey: .end)
    }

    private enum CodingKeys: String, CodingKey { case frequency, interval, end }
}

public enum CalendarSchedule: Codable, Equatable, Sendable {
    case timed(start: String, end: String, timeZone: String)
    case allDay(startDate: String, endDateExclusive: String)

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        switch try container.decode(String.self, forKey: .kind) {
        case "timed":
            self = .timed(
                start: try container.decode(String.self, forKey: .start),
                end: try container.decode(String.self, forKey: .end),
                timeZone: try container.decode(String.self, forKey: .timeZone)
            )
        case "allDay":
            self = .allDay(
                startDate: try container.decode(String.self, forKey: .startDate),
                endDateExclusive: try container.decode(String.self, forKey: .endDateExclusive)
            )
        default:
            throw DecodingError.dataCorruptedError(
                forKey: .kind,
                in: container,
                debugDescription: "calendar schedule kind must be timed or allDay"
            )
        }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case .timed(let start, let end, let timeZone):
            try container.encode("timed", forKey: .kind)
            try container.encode(start, forKey: .start)
            try container.encode(end, forKey: .end)
            try container.encode(timeZone, forKey: .timeZone)
        case .allDay(let startDate, let endDateExclusive):
            try container.encode("allDay", forKey: .kind)
            try container.encode(startDate, forKey: .startDate)
            try container.encode(endDateExclusive, forKey: .endDateExclusive)
        }
    }

    private enum CodingKeys: String, CodingKey {
        case kind, start, end, timeZone, startDate, endDateExclusive
    }
}

public struct CalendarItem: Codable, Equatable, Identifiable, Sendable {
    public let id: String
    public let collectionId: String
    public let kind: CalendarItemKind
    public let title: String
    public let schedule: CalendarSchedule
    public let notes: String?
    public let location: String?
    public let importance: CalendarImportance?
    public let recurrence: CalendarRecurrenceRule?

    public init(
        id: String,
        collectionId: String,
        kind: CalendarItemKind,
        title: String,
        schedule: CalendarSchedule,
        notes: String? = nil,
        location: String? = nil,
        importance: CalendarImportance? = nil,
        recurrence: CalendarRecurrenceRule? = nil
    ) {
        self.id = id
        self.collectionId = collectionId
        self.kind = kind
        self.title = title
        self.schedule = schedule
        self.notes = notes
        self.location = location
        self.importance = importance
        self.recurrence = recurrence
    }
}

public struct CalendarOccurrence: Equatable, Identifiable, Sendable {
    public let id: String
    public let itemID: String
    public let originalStart: String
    public let collectionId: String
    public let kind: CalendarItemKind
    public let title: String
    public let schedule: CalendarSchedule
    public let notes: String?
    public let location: String?
    public let importance: CalendarImportance?
    public let isRecurring: Bool

    public init(
        id: String,
        itemID: String,
        originalStart: String,
        collectionId: String,
        kind: CalendarItemKind,
        title: String,
        schedule: CalendarSchedule,
        notes: String?,
        location: String?,
        importance: CalendarImportance?,
        isRecurring: Bool
    ) {
        self.id = id
        self.itemID = itemID
        self.originalStart = originalStart
        self.collectionId = collectionId
        self.kind = kind
        self.title = title
        self.schedule = schedule
        self.notes = notes
        self.location = location
        self.importance = importance
        self.isRecurring = isRecurring
    }

    public func concreteItem(recurrence: CalendarRecurrenceRule? = nil) -> CalendarItem {
        CalendarItem(
            id: itemID,
            collectionId: collectionId,
            kind: kind,
            title: title,
            schedule: schedule,
            notes: notes,
            location: location,
            importance: importance,
            recurrence: recurrence
        )
    }
}

public enum CalendarMutationScope: String, CaseIterable, Sendable {
    case occurrence
    case series
}

public struct CalendarMutationTarget: Equatable, Sendable {
    public let itemID: String
    public let originalStart: String
    public let scope: CalendarMutationScope

    public init(itemID: String, originalStart: String, scope: CalendarMutationScope) {
        self.itemID = itemID
        self.originalStart = originalStart
        self.scope = scope
    }
}

public enum CalendarOccurrenceExpansion {
    public static func occurrences(
        for item: CalendarItem,
        in interval: DateInterval,
        calendar inputCalendar: Foundation.Calendar = .current
    ) -> [CalendarOccurrence] {
        guard let first = scheduleInterval(item.schedule) else { return [] }
        guard let recurrence = item.recurrence else {
            guard first.start < interval.end && first.end > interval.start else { return [] }
            return [occurrence(item: item, schedule: item.schedule, originalStart: scheduleStartKey(item.schedule), recurring: false)]
        }
        guard recurrence.interval > 0 else { return [] }

        var calendar = inputCalendar
        if case .timed(_, _, let timeZone) = item.schedule, let zone = TimeZone(identifier: timeZone) {
            calendar.timeZone = zone
        }
        let component = recurrence.frequency.calendarComponent
        let distance = max(0, calendar.dateComponents([component], from: first.start, to: interval.start).value(for: component) ?? 0)
        var index = max(0, distance / recurrence.interval)
        while index > 0 {
            guard let previous = shiftedSchedule(
                item.schedule,
                component: component,
                value: (index - 1) * recurrence.interval,
                calendar: calendar
            ), let previousInterval = scheduleInterval(previous), previousInterval.end > interval.start
            else { break }
            index -= 1
        }
        var results: [CalendarOccurrence] = []

        while true {
            if case .count(let count)? = recurrence.end, index >= count { break }
            guard let shifted = shiftedSchedule(item.schedule, component: component, value: index * recurrence.interval, calendar: calendar),
                  let shiftedInterval = scheduleInterval(shifted)
            else { break }
            if case .until(let date)? = recurrence.end,
               let until = calendarDate(date, calendar: calendar),
               shiftedInterval.start >= (calendar.date(byAdding: .day, value: 1, to: until) ?? until) {
                break
            }
            if shiftedInterval.start >= interval.end { break }
            if shiftedInterval.end > interval.start {
                results.append(occurrence(item: item, schedule: shifted, originalStart: scheduleStartKey(shifted), recurring: true))
            }
            index += 1
        }
        return results
    }

    public static func scheduleInterval(_ schedule: CalendarSchedule) -> DateInterval? {
        switch schedule {
        case .timed(let start, let end, _):
            guard let startDate = isoDate(start), let endDate = isoDate(end), endDate > startDate else { return nil }
            return DateInterval(start: startDate, end: endDate)
        case .allDay(let startDate, let endDateExclusive):
            var calendar = Foundation.Calendar(identifier: .gregorian)
            calendar.timeZone = .current
            guard let start = calendarDate(startDate, calendar: calendar),
                  let end = calendarDate(endDateExclusive, calendar: calendar),
                  end > start
            else { return nil }
            return DateInterval(start: start, end: end)
        }
    }

    public static func scheduleStartKey(_ schedule: CalendarSchedule) -> String {
        switch schedule {
        case .timed(let start, _, _): return start
        case .allDay(let startDate, _): return startDate
        }
    }

    private static func occurrence(item: CalendarItem, schedule: CalendarSchedule, originalStart: String, recurring: Bool) -> CalendarOccurrence {
        CalendarOccurrence(
            id: recurring ? "\(item.id)@\(originalStart)" : item.id,
            itemID: item.id,
            originalStart: originalStart,
            collectionId: item.collectionId,
            kind: item.kind,
            title: item.title,
            schedule: schedule,
            notes: item.notes,
            location: item.location,
            importance: item.importance,
            isRecurring: recurring
        )
    }

    private static func shiftedSchedule(
        _ schedule: CalendarSchedule,
        component: Foundation.Calendar.Component,
        value: Int,
        calendar: Foundation.Calendar
    ) -> CalendarSchedule? {
        switch schedule {
        case .timed(let start, let end, let timeZone):
            guard let startDate = isoDate(start), let endDate = isoDate(end),
                  let shiftedStart = calendar.date(byAdding: component, value: value, to: startDate),
                  let shiftedEnd = calendar.date(byAdding: component, value: value, to: endDate)
            else { return nil }
            return .timed(start: isoFormatter.string(from: shiftedStart), end: isoFormatter.string(from: shiftedEnd), timeZone: timeZone)
        case .allDay(let startDate, let endDateExclusive):
            guard let start = calendarDate(startDate, calendar: calendar),
                  let end = calendarDate(endDateExclusive, calendar: calendar),
                  let shiftedStart = calendar.date(byAdding: component, value: value, to: start),
                  let shiftedEnd = calendar.date(byAdding: component, value: value, to: end)
            else { return nil }
            return .allDay(startDate: dateFormatter(calendar: calendar).string(from: shiftedStart), endDateExclusive: dateFormatter(calendar: calendar).string(from: shiftedEnd))
        }
    }

    private static func isoDate(_ value: String) -> Date? {
        if let date = isoFormatter.date(from: value) { return date }
        return fractionalISOFormatter.date(from: value)
    }

    private static func calendarDate(_ value: String, calendar: Foundation.Calendar) -> Date? {
        let formatter = dateFormatter(calendar: calendar)
        guard let date = formatter.date(from: value), formatter.string(from: date) == value else { return nil }
        return date
    }

    private static func dateFormatter(calendar: Foundation.Calendar) -> DateFormatter {
        let formatter = DateFormatter()
        formatter.calendar = calendar
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = calendar.timeZone
        formatter.dateFormat = "yyyy-MM-dd"
        formatter.isLenient = false
        return formatter
    }

    private static let isoFormatter = ISO8601DateFormatter()
    private static let fractionalISOFormatter: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions.insert(.withFractionalSeconds)
        return formatter
    }()
}

private extension CalendarRecurrenceFrequency {
    var calendarComponent: Foundation.Calendar.Component {
        switch self {
        case .daily: return .day
        case .weekly: return .weekOfYear
        case .monthly: return .month
        case .yearly: return .year
        }
    }
}

public enum CalendarViewMode: String, CaseIterable, Sendable {
    case compact
    case expanded
    case maximized
}

public enum CalendarResponsiveModeDefaults {
    // Receipt: perf/fixtures/calendar/widget.tsx, visually verified and measured in
    // perf/receipts/calendar-primitive.json on 2026-08-10.
    public static func mode(width: Double, height: Double) -> CalendarViewMode {
        if width >= 720, height >= 520 { return .maximized }
        if width >= 620, height >= 360 { return .expanded }
        return .compact
    }

    public static func minimumSize(for mode: CalendarViewMode) -> (width: Double, height: Double) {
        switch mode {
        case .compact: return (300, 300)
        case .expanded: return (620, 360)
        case .maximized: return (720, 520)
        }
    }
}

public enum CalendarDateNavigation {
    public static func moved(
        _ selectedDate: Date,
        direction: Int,
        mode: CalendarViewMode,
        calendar: Foundation.Calendar = .current
    ) -> Date {
        let component: Foundation.Calendar.Component
        switch mode {
        case .compact: component = .day
        case .expanded: component = .weekOfYear
        case .maximized: component = .month
        }
        return calendar.date(byAdding: component, value: direction, to: selectedDate) ?? selectedDate
    }

    public static func visibleInterval(
        containing selectedDate: Date,
        mode: CalendarViewMode,
        calendar: Foundation.Calendar = .current
    ) -> DateInterval {
        switch mode {
        case .compact:
            let start = calendar.startOfDay(for: selectedDate)
            return DateInterval(start: start, end: calendar.date(byAdding: .day, value: 1, to: start) ?? start)
        case .expanded:
            return calendar.dateInterval(of: .weekOfYear, for: selectedDate)
                ?? DateInterval(start: selectedDate, end: selectedDate)
        case .maximized:
            guard let month = calendar.dateInterval(of: .month, for: selectedDate),
                  let firstWeek = calendar.dateInterval(of: .weekOfYear, for: month.start),
                  let lastDay = calendar.date(byAdding: .day, value: -1, to: month.end),
                  let lastWeek = calendar.dateInterval(of: .weekOfYear, for: lastDay)
            else { return DateInterval(start: selectedDate, end: selectedDate) }
            return DateInterval(start: firstWeek.start, end: lastWeek.end)
        }
    }
}
