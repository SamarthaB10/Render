import Combine
import Darwin
import Foundation
import RenderHostCore

struct CalendarSourceCapabilities: Equatable {
    let read: Bool
    let create: Bool
    let update: Bool
    let delete: Bool
}

enum CalendarMutationIntent: Equatable {
    case create(CalendarItem)
    case update(CalendarItem, target: CalendarMutationTarget)
    case delete(CalendarMutationTarget)
}

protocol CalendarSource: AnyObject, ObservableObject where ObjectWillChangePublisher == ObservableObjectPublisher {
    var capabilities: CalendarSourceCapabilities { get }
    var collections: [CalendarCollection] { get }
    var issue: String? { get }

    func reload()
    func occurrences(in interval: DateInterval, collectionIDs: Set<String>) -> [CalendarOccurrence]
    func item(id: String) -> CalendarItem?
    @discardableResult func perform(_ intent: CalendarMutationIntent) throws -> CalendarItem
    func saveCollection(_ collection: CalendarCollection) throws
}

final class AnyCalendarSource: ObservableObject, CalendarSource {
    private let capabilitiesValue: () -> CalendarSourceCapabilities
    private let collectionsValue: () -> [CalendarCollection]
    private let issueValue: () -> String?
    private let reloadValue: () -> Void
    private let occurrencesValue: (DateInterval, Set<String>) -> [CalendarOccurrence]
    private let itemValue: (String) -> CalendarItem?
    private let performValue: (CalendarMutationIntent) throws -> CalendarItem
    private let saveCollectionValue: (CalendarCollection) throws -> Void
    private var observation: AnyCancellable?

    init<Source: CalendarSource>(_ source: Source) {
        capabilitiesValue = { source.capabilities }
        collectionsValue = { source.collections }
        issueValue = { source.issue }
        reloadValue = source.reload
        occurrencesValue = source.occurrences
        itemValue = source.item
        performValue = source.perform
        saveCollectionValue = source.saveCollection
        observation = source.objectWillChange.sink { [weak self] _ in self?.objectWillChange.send() }
    }

    var capabilities: CalendarSourceCapabilities { capabilitiesValue() }
    var collections: [CalendarCollection] { collectionsValue() }
    var issue: String? { issueValue() }
    func reload() { reloadValue() }
    func occurrences(in interval: DateInterval, collectionIDs: Set<String>) -> [CalendarOccurrence] {
        occurrencesValue(interval, collectionIDs)
    }
    func item(id: String) -> CalendarItem? { itemValue(id) }
    func perform(_ intent: CalendarMutationIntent) throws -> CalendarItem { try performValue(intent) }
    func saveCollection(_ collection: CalendarCollection) throws { try saveCollectionValue(collection) }
}

private struct LocalCalendarOccurrenceOverride: Codable {
    let itemID: String
    let originalStart: String
    let replacement: CalendarItem?
}

private struct LocalCalendarDatabase: Codable {
    let schemaVersion: Int
    var collections: [CalendarCollection]
    var items: [CalendarItem]
    var occurrenceOverrides: [LocalCalendarOccurrenceOverride]

    static let empty = LocalCalendarDatabase(
        schemaVersion: 1,
        collections: [CalendarCollection(id: "personal", title: "Personal", color: "#0a84ff")],
        items: [],
        occurrenceOverrides: []
    )

    init(
        schemaVersion: Int,
        collections: [CalendarCollection],
        items: [CalendarItem],
        occurrenceOverrides: [LocalCalendarOccurrenceOverride]
    ) {
        self.schemaVersion = schemaVersion
        self.collections = collections
        self.items = items
        self.occurrenceOverrides = occurrenceOverrides
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        schemaVersion = try container.decode(Int.self, forKey: .schemaVersion)
        collections = try container.decode([CalendarCollection].self, forKey: .collections)
        items = try container.decode([CalendarItem].self, forKey: .items)
        occurrenceOverrides = try container.decodeIfPresent([LocalCalendarOccurrenceOverride].self, forKey: .occurrenceOverrides) ?? []
    }

    private enum CodingKeys: String, CodingKey { case schemaVersion, collections, items, occurrenceOverrides }
}

private enum LocalCalendarSourceError: LocalizedError {
    case unsupportedSchema(Int)
    case collectionUnavailable(String)
    case collectionReadOnly(String)
    case duplicateItem(String)
    case itemUnavailable(String)
    case invalidItem(String)
    case storageUnavailable(String)
    case readOnly

    var errorDescription: String? {
        switch self {
        case .unsupportedSchema(let version):
            return "Local Calendar Source schema \(version) is unsupported; update Render before editing this calendar"
        case .collectionUnavailable(let id):
            return "Calendar collection '\(id)' is unavailable; choose a writable collection and try again"
        case .collectionReadOnly(let title):
            return "Calendar collection '\(title)' is read-only; choose a writable collection and try again"
        case .duplicateItem(let id):
            return "Calendar Item '\(id)' already exists; reload the calendar and try again"
        case .itemUnavailable(let id):
            return "Calendar Item '\(id)' no longer exists; reload the calendar and try again"
        case .invalidItem(let reason):
            return "Calendar Item is invalid: \(reason)"
        case .storageUnavailable(let reason):
            return "Local Calendar Source could not save changes: \(reason)"
        case .readOnly:
            return "This Calendar View uses literal items and is read-only; bind a Calendar Source role to edit it"
        }
    }
}

final class LocalCalendarSource: ObservableObject, CalendarSource {
    private static let storeDidChange = Notification.Name("dev.render.calendar-store-did-change")

    static var defaultFileURL: URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support")
        return base.appendingPathComponent("Render/Calendar/local-calendar.json")
    }

    let capabilities = CalendarSourceCapabilities(read: true, create: true, update: true, delete: true)
    @Published private(set) var collections: [CalendarCollection]
    @Published private(set) var issue: String?

    private let fileURL: URL
    private let sourceID = UUID().uuidString
    private var database: LocalCalendarDatabase
    private var storeObserver: NSObjectProtocol?

    init(fileURL: URL = LocalCalendarSource.defaultFileURL) {
        self.fileURL = fileURL
        database = .empty
        collections = database.collections
        issue = nil
        storeObserver = DistributedNotificationCenter.default().addObserver(
            forName: Self.storeDidChange,
            object: nil,
            queue: .main
        ) { [weak self] notification in
            guard let self, notification.object as? String != self.sourceID else { return }
            self.reload()
            self.objectWillChange.send()
        }
        reload()
    }

    deinit {
        if let storeObserver {
            DistributedNotificationCenter.default().removeObserver(storeObserver)
        }
    }

    func reload() {
        do {
            let decoded = try loadDatabase()
            database = decoded
            let nextCollections = sortedCollections(decoded.collections)
            if collections != nextCollections { collections = nextCollections }
            if issue != nil { issue = nil }
        } catch {
            let message = error.localizedDescription
            if issue != message { issue = message }
        }
    }

    func occurrences(in interval: DateInterval, collectionIDs: Set<String>) -> [CalendarOccurrence] {
        var overrides: [String: LocalCalendarOccurrenceOverride] = [:]
        database.occurrenceOverrides.forEach {
            overrides[Self.overrideKey(itemID: $0.itemID, originalStart: $0.originalStart)] = $0
        }
        var appliedOverrideKeys = Set<String>()
        var occurrences = database.items
            .filter { collectionIDs.contains($0.collectionId) }
            .flatMap { item in
                CalendarOccurrenceExpansion.occurrences(for: item, in: interval).compactMap { occurrence in
                    let key = Self.overrideKey(itemID: item.id, originalStart: occurrence.originalStart)
                    guard let override = overrides[key] else {
                        return occurrence
                    }
                    appliedOverrideKeys.insert(key)
                    guard let replacement = override.replacement,
                          collectionIDs.contains(replacement.collectionId),
                          let concrete = CalendarOccurrenceExpansion.occurrences(for: replacement, in: interval).first
                    else { return nil }
                    return CalendarOccurrence(
                        id: occurrence.id,
                        itemID: item.id,
                        originalStart: occurrence.originalStart,
                        collectionId: concrete.collectionId,
                        kind: concrete.kind,
                        title: concrete.title,
                        schedule: concrete.schedule,
                        notes: concrete.notes,
                        location: concrete.location,
                        importance: concrete.importance,
                        isRecurring: true
                    )
                }
            }
        for (key, override) in overrides where !appliedOverrideKeys.contains(key) {
            guard let replacement = override.replacement,
                  collectionIDs.contains(replacement.collectionId),
                  let concrete = CalendarOccurrenceExpansion.occurrences(for: replacement, in: interval).first
            else { continue }
            occurrences.append(CalendarOccurrence(
                id: "\(override.itemID)@\(override.originalStart)",
                itemID: override.itemID,
                originalStart: override.originalStart,
                collectionId: concrete.collectionId,
                kind: concrete.kind,
                title: concrete.title,
                schedule: concrete.schedule,
                notes: concrete.notes,
                location: concrete.location,
                importance: concrete.importance,
                isRecurring: true
            ))
        }
        return occurrences.sorted(by: Self.occursBefore)
    }

    func item(id: String) -> CalendarItem? {
        reload()
        return database.items.first { $0.id == id }
    }

    @discardableResult
    func perform(_ intent: CalendarMutationIntent) throws -> CalendarItem {
        do {
            return try withExclusiveLock {
                database = try loadDatabase()
                let confirmed: CalendarItem
                switch intent {
            case .create(let item):
                try validate(item)
                guard !database.items.contains(where: { $0.id == item.id }) else {
                    throw LocalCalendarSourceError.duplicateItem(item.id)
                }
                database.items.append(item)
                confirmed = item
            case .update(let item, let target):
                try validate(item)
                guard let index = database.items.firstIndex(where: { $0.id == target.itemID }) else {
                    throw LocalCalendarSourceError.itemUnavailable(target.itemID)
                }
                switch target.scope {
                case .series:
                    guard item.id == target.itemID else { throw LocalCalendarSourceError.invalidItem("series identity cannot change") }
                    database.items[index] = item
                    database.occurrenceOverrides.removeAll { $0.itemID == target.itemID }
                case .occurrence:
                    guard database.items[index].recurrence != nil else {
                        throw LocalCalendarSourceError.invalidItem("occurrence scope requires a recurring Calendar Item")
                    }
                    let replacement = CalendarItem(
                        id: target.itemID,
                        collectionId: item.collectionId,
                        kind: item.kind,
                        title: item.title,
                        schedule: item.schedule,
                        notes: item.notes,
                        location: item.location,
                        importance: item.importance
                    )
                    upsertOverride(itemID: target.itemID, originalStart: target.originalStart, replacement: replacement)
                }
                confirmed = item
            case .delete(let target):
                guard let index = database.items.firstIndex(where: { $0.id == target.itemID }) else {
                    throw LocalCalendarSourceError.itemUnavailable(target.itemID)
                }
                let item = database.items[index]
                try requireWritableCollection(item.collectionId)
                switch target.scope {
                case .series:
                    confirmed = database.items.remove(at: index)
                    database.occurrenceOverrides.removeAll { $0.itemID == target.itemID }
                case .occurrence:
                    guard item.recurrence != nil else {
                        throw LocalCalendarSourceError.invalidItem("occurrence scope requires a recurring Calendar Item")
                    }
                    upsertOverride(itemID: target.itemID, originalStart: target.originalStart, replacement: nil)
                    confirmed = item
                }
                }
                try persist()
                if issue != nil { issue = nil }
                objectWillChange.send()
                return confirmed
            }
        } catch {
            reload()
            throw error
        }
    }

    func saveCollection(_ collection: CalendarCollection) throws {
        do {
            try withExclusiveLock {
                database = try loadDatabase()
                guard !collection.id.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                    throw LocalCalendarSourceError.invalidItem("collection id must be non-empty")
                }
                guard !collection.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                    throw LocalCalendarSourceError.invalidItem("collection title must be non-empty")
                }
                if let index = database.collections.firstIndex(where: { $0.id == collection.id }) {
                    database.collections[index] = collection
                } else {
                    database.collections.append(collection)
                }
                try persist()
                collections = sortedCollections(database.collections)
                if issue != nil { issue = nil }
            }
        } catch {
            reload()
            throw error
        }
    }

    private func loadDatabase() throws -> LocalCalendarDatabase {
        guard FileManager.default.fileExists(atPath: fileURL.path) else { return .empty }
        let decoded = try JSONDecoder().decode(LocalCalendarDatabase.self, from: Data(contentsOf: fileURL))
        guard decoded.schemaVersion == 1 else { throw LocalCalendarSourceError.unsupportedSchema(decoded.schemaVersion) }
        return decoded
    }

    private func sortedCollections(_ values: [CalendarCollection]) -> [CalendarCollection] {
        values.sorted { $0.title.localizedCaseInsensitiveCompare($1.title) == .orderedAscending }
    }

    private func withExclusiveLock<T>(_ operation: () throws -> T) throws -> T {
        try FileManager.default.createDirectory(at: fileURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        let descriptor = Darwin.open(fileURL.path + ".lock", O_CREAT | O_RDWR | O_EXLOCK, S_IRUSR | S_IWUSR)
        guard descriptor >= 0 else {
            throw LocalCalendarSourceError.storageUnavailable(String(cString: strerror(errno)))
        }
        defer { Darwin.close(descriptor) }
        return try operation()
    }

    private func validate(_ item: CalendarItem) throws {
        guard !item.id.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            throw LocalCalendarSourceError.invalidItem("id must be non-empty")
        }
        guard !item.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            throw LocalCalendarSourceError.invalidItem("title must be non-empty")
        }
        try requireWritableCollection(item.collectionId)
        switch item.schedule {
        case .timed(let start, let end, let timeZone):
            guard let startDate = Self.isoDate(start), let endDate = Self.isoDate(end), endDate > startDate else {
                throw LocalCalendarSourceError.invalidItem("timed schedule end must be after start")
            }
            guard TimeZone(identifier: timeZone) != nil else {
                throw LocalCalendarSourceError.invalidItem("timed schedule timeZone must be an IANA time-zone identifier")
            }
        case .allDay(let startDate, let endDateExclusive):
            guard let start = Self.calendarDate(startDate), let end = Self.calendarDate(endDateExclusive), end > start else {
                throw LocalCalendarSourceError.invalidItem("all-day endDateExclusive must be after startDate")
            }
        }
        if let recurrence = item.recurrence {
            guard recurrence.interval > 0 else {
                throw LocalCalendarSourceError.invalidItem("recurrence interval must be greater than zero")
            }
            switch recurrence.end {
            case .until(let date):
                guard Self.calendarDate(date) != nil else {
                    throw LocalCalendarSourceError.invalidItem("recurrence until date must be a valid ISO calendar date")
                }
                guard date >= Self.scheduleStartDate(item.schedule) else {
                    throw LocalCalendarSourceError.invalidItem("recurrence until date must be on or after the first scheduled date")
                }
            case .count(let count):
                guard count > 0 else {
                    throw LocalCalendarSourceError.invalidItem("recurrence count must be greater than zero")
                }
            case nil: break
            }
        }
    }

    private func requireWritableCollection(_ id: String) throws {
        guard let collection = database.collections.first(where: { $0.id == id }) else {
            throw LocalCalendarSourceError.collectionUnavailable(id)
        }
        guard collection.allowsWrites else { throw LocalCalendarSourceError.collectionReadOnly(collection.title) }
    }

    private func upsertOverride(itemID: String, originalStart: String, replacement: CalendarItem?) {
        database.occurrenceOverrides.removeAll { $0.itemID == itemID && $0.originalStart == originalStart }
        database.occurrenceOverrides.append(
            LocalCalendarOccurrenceOverride(itemID: itemID, originalStart: originalStart, replacement: replacement)
        )
    }

    private func persist() throws {
        try FileManager.default.createDirectory(
            at: fileURL.deletingLastPathComponent(),
            withIntermediateDirectories: true
        )
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        try encoder.encode(database).write(to: fileURL, options: .atomic)
        DistributedNotificationCenter.default().postNotificationName(
            Self.storeDidChange,
            object: sourceID,
            userInfo: nil,
            deliverImmediately: true
        )
    }

    private static func occursBefore(_ left: CalendarOccurrence, _ right: CalendarOccurrence) -> Bool {
        let leftStart = scheduleStart(left.schedule)
        let rightStart = scheduleStart(right.schedule)
        if leftStart != rightStart { return leftStart < rightStart }
        return left.title.localizedCaseInsensitiveCompare(right.title) == .orderedAscending
    }

    private static func scheduleStart(_ schedule: CalendarSchedule) -> Date {
        switch schedule {
        case .timed(let start, _, _): return isoDate(start) ?? .distantFuture
        case .allDay(let startDate, _): return calendarDate(startDate) ?? .distantFuture
        }
    }

    private static func isoDate(_ value: String) -> Date? {
        let formatter = ISO8601DateFormatter()
        if let date = formatter.date(from: value) { return date }
        formatter.formatOptions.insert(.withFractionalSeconds)
        return formatter.date(from: value)
    }

    private static func calendarDate(_ value: String) -> Date? {
        let formatter = DateFormatter()
        formatter.calendar = Foundation.Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = .current
        formatter.dateFormat = "yyyy-MM-dd"
        formatter.isLenient = false
        guard let date = formatter.date(from: value), formatter.string(from: date) == value else { return nil }
        return date
    }

    private static func scheduleStartDate(_ schedule: CalendarSchedule) -> String {
        switch schedule {
        case .allDay(let startDate, _):
            return startDate
        case .timed(let start, _, let timeZone):
            guard let date = isoDate(start) else { return "" }
            let formatter = DateFormatter()
            formatter.calendar = Foundation.Calendar(identifier: .gregorian)
            formatter.locale = Locale(identifier: "en_US_POSIX")
            formatter.timeZone = TimeZone(identifier: timeZone)
            formatter.dateFormat = "yyyy-MM-dd"
            return formatter.string(from: date)
        }
    }

    private static func overrideKey(itemID: String, originalStart: String) -> String {
        "\(itemID)\u{1f}\(originalStart)"
    }
}

final class LiteralCalendarSource: ObservableObject, CalendarSource {
    let capabilities = CalendarSourceCapabilities(read: true, create: false, update: false, delete: false)
    @Published private(set) var collections: [CalendarCollection]
    @Published private(set) var issue: String?
    private let items: [CalendarItem]

    init(collections: [CalendarCollection], items: [CalendarItem]) {
        self.collections = collections
        self.items = items
        issue = nil
    }

    func reload() {}

    func occurrences(in interval: DateInterval, collectionIDs: Set<String>) -> [CalendarOccurrence] {
        items
            .filter { collectionIDs.contains($0.collectionId) }
            .flatMap { CalendarOccurrenceExpansion.occurrences(for: $0, in: interval) }
            .sorted {
                let left = CalendarOccurrenceExpansion.scheduleInterval($0.schedule)?.start ?? .distantFuture
                let right = CalendarOccurrenceExpansion.scheduleInterval($1.schedule)?.start ?? .distantFuture
                return left == right
                    ? $0.title.localizedCaseInsensitiveCompare($1.title) == .orderedAscending
                    : left < right
            }
    }

    func item(id: String) -> CalendarItem? { items.first { $0.id == id } }

    func perform(_ intent: CalendarMutationIntent) throws -> CalendarItem {
        throw LocalCalendarSourceError.readOnly
    }

    func saveCollection(_ collection: CalendarCollection) throws {
        throw LocalCalendarSourceError.readOnly
    }
}

private struct StoredCalendarSourceBindings: Codable {
    var collectionIDsByRole: [String: [String]] = [:]
}

final class CalendarSourceBindingStore: ObservableObject {
    @Published private var bindings: StoredCalendarSourceBindings
    @Published private(set) var issue: String?
    private let fileURL: URL?

    init(workspace: String?) {
        fileURL = workspace.map {
            URL(fileURLWithPath: $0).appendingPathComponent(".render/runtime/calendar-source-bindings.json")
        }
        bindings = StoredCalendarSourceBindings()
        issue = nil
        guard let fileURL, FileManager.default.fileExists(atPath: fileURL.path) else { return }
        do {
            bindings = try JSONDecoder().decode(StoredCalendarSourceBindings.self, from: Data(contentsOf: fileURL))
        } catch {
            issue = "Calendar Source bindings could not be read: \(error.localizedDescription). The existing file was left unchanged"
        }
    }

    func collectionIDs(for role: String, available: [CalendarCollection]) -> Set<String> {
        let availableIDs = Set(available.map(\.id))
        guard let stored = bindings.collectionIDsByRole[role] else { return availableIDs }
        return Set(stored).intersection(availableIDs)
    }

    func saveCollectionIDs(_ ids: Set<String>, for role: String) throws {
        if let issue { throw LocalCalendarSourceError.storageUnavailable(issue) }
        let previous = bindings
        bindings.collectionIDsByRole[role] = ids.sorted()
        guard let fileURL else { return }
        do {
            let data = try JSONEncoder().encode(bindings)
            try FileManager.default.createDirectory(at: fileURL.deletingLastPathComponent(), withIntermediateDirectories: true)
            try data.write(to: fileURL, options: .atomic)
            issue = nil
        } catch {
            bindings = previous
            issue = "Calendar Source bindings could not be saved: \(error.localizedDescription)"
            throw LocalCalendarSourceError.storageUnavailable(error.localizedDescription)
        }
    }
}
