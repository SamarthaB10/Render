import AppKit
import SwiftUI
import RenderHostCore

struct WidgetCalendarView: View {
    let sourceRole: String?
    let configurationID: String
    let configuredSelectedDate: String?
    let requestedMode: String
    let onModeChange: ((String) -> Void)?
    @ObservedObject var source: AnyCalendarSource
    @ObservedObject var bindings: CalendarSourceBindingStore
    @AppStorage private var calendarAppearance: String

    @State private var selectedDate: Date
    @State private var visibleCollections: [CalendarCollection] = []
    @State private var visibleItems: [CalendarOccurrence] = []
    @State private var conflictingItemIDs: Set<String> = []
    @State private var selectedCollectionIDs: Set<String> = []
    @State private var loadedBinding = false
    @State private var showsDatePicker = false
    @State private var editingRequest: CalendarItemEditRequest?
    @State private var pendingRecurringOccurrence: CalendarOccurrence?
    @State private var createsItem = false
    @State private var createsCollection = false
    @State private var errorMessage: String?
    @State private var refreshPending = false

    init(
        sourceRole: String?,
        selectedDate: String?,
        configurationID: String,
        appearanceStorageKey: String,
        requestedMode: String,
        source: AnyCalendarSource,
        bindings: CalendarSourceBindingStore,
        onModeChange: ((String) -> Void)?
    ) {
        self.sourceRole = sourceRole
        self.configurationID = configurationID
        configuredSelectedDate = selectedDate
        _calendarAppearance = AppStorage(wrappedValue: "dark", appearanceStorageKey)
        self.requestedMode = requestedMode
        self.source = source
        self.bindings = bindings
        self.onModeChange = onModeChange
        _selectedDate = State(initialValue: Self.date(selectedDate) ?? Date())
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            header
            if let message = errorMessage ?? bindings.issue ?? source.issue ?? capabilityIssue {
                Text(message)
                    .font(.caption)
                    .foregroundColor(.red)
                    .accessibilityLabel("Calendar error: \(message)")
            }
            calendarBody
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(calendarAppearance == "dark" ? Color.black : Color(white: 0.96))
        .environment(\.colorScheme, calendarAppearance == "dark" ? .dark : .light)
        .onAppear(perform: refresh)
        .onChange(of: selectedDate) { _ in refreshItems() }
        .onChange(of: requestedMode) { _ in refreshItems() }
        .onChange(of: configurationID) { _ in resetConfiguration() }
        .onReceive(source.objectWillChange) { _ in
            scheduleRefresh()
        }
        .sheet(isPresented: $createsItem) {
            CalendarItemEditor(
                item: nil,
                selectedDate: selectedDate,
                collections: writableCollections,
                onSave: confirmCreate,
                onDelete: nil
            )
        }
        .sheet(item: $editingRequest) { request in
            CalendarItemEditor(
                item: request.item,
                selectedDate: selectedDate,
                collections: writableCollections,
                allowsRecurrence: request.target.scope == .series,
                onSave: { confirmUpdate(request: request, replacement: $0) },
                onDelete: source.capabilities.delete ? { confirmDelete(request.target) } : nil
            )
        }
        .sheet(isPresented: $createsCollection) {
            CalendarCollectionEditor(onSave: confirmCollection)
        }
        .confirmationDialog(
            "Edit recurring Calendar Item",
            isPresented: Binding(
                get: { pendingRecurringOccurrence != nil },
                set: { if !$0 { pendingRecurringOccurrence = nil } }
            )
        ) {
            Button("This Occurrence") { beginPendingEdit(scope: .occurrence) }
            Button("Entire Series") { beginPendingEdit(scope: .series) }
            Button("Cancel", role: .cancel) { pendingRecurringOccurrence = nil }
        } message: {
            Text("Choose whether this change affects only the selected occurrence or its whole series.")
        }
    }

    private var header: some View {
        HStack(spacing: 8) {
            Button(action: { navigate(-1) }) {
                Image(systemName: "chevron.left")
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Previous \(mode.unitTitle)")

            Button(action: { showsDatePicker.toggle() }) {
                Text(Self.monthYearFormatter.string(from: selectedDate))
                    .font(.headline)
            }
            .buttonStyle(.plain)
            .popover(isPresented: $showsDatePicker) {
                DatePicker("Selected date", selection: $selectedDate, displayedComponents: .date)
                    .datePickerStyle(.graphical)
                    .padding()
            }

            Button(action: { navigate(1) }) {
                Image(systemName: "chevron.right")
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Next \(mode.unitTitle)")

            Button("Today") { selectedDate = Date() }
                .buttonStyle(.borderless)

            Spacer(minLength: 0)

            collectionFilter

            Button(action: cycleMode) {
                Text(mode.title)
            }
            .buttonStyle(.borderless)
            .accessibilityLabel("Calendar mode: \(mode.title). Activate for next mode")

            Button(action: toggleAppearance) {
                Image(systemName: calendarAppearance == "dark" ? "sun.max.fill" : "moon.fill")
            }
            .buttonStyle(.plain)
            .accessibilityLabel(calendarAppearance == "dark" ? "Switch Calendar to light mode" : "Switch Calendar to dark mode")

            Button(action: { createsItem = true }) {
                Image(systemName: "plus")
            }
            .buttonStyle(.plain)
            .disabled(writableCollections.isEmpty)
            .accessibilityLabel(writableCollections.isEmpty ? "Create unavailable: no writable Calendar Collection" : "Create Calendar Item")
        }
    }

    private var collectionFilter: some View {
        Menu {
            ForEach(visibleCollections) { collection in
                Button(action: { toggle(collection.id) }) {
                    Label(collection.title, systemImage: selectedCollectionIDs.contains(collection.id) ? "checkmark.circle.fill" : "circle")
                }
            }
            if sourceRole != nil, source.capabilities.create {
                Divider()
                Button("New Collection…") { createsCollection = true }
            }
        } label: {
            Image(systemName: "calendar")
        }
        .menuStyle(.borderlessButton)
        .help("Filter Calendar Collections")
    }

    @ViewBuilder private var calendarBody: some View {
        switch mode {
        case .compact: dayAgenda(selectedDate)
        case .expanded: weekView
        case .maximized: monthView
        }
    }

    private func dayAgenda(_ date: Date) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(Self.dayFormatter.string(from: date))
                .font(.title2.weight(.semibold))
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 6) {
                    let items = items(on: date)
                    if items.isEmpty {
                        Text("No Calendar Items")
                            .foregroundColor(.secondary)
                            .frame(maxWidth: .infinity, alignment: .center)
                            .padding(.top)
                    }
                    ForEach(items) { item in itemRow(item) }
                }
            }
        }
    }

    private var weekView: some View {
        let days = dates(in: CalendarDateNavigation.visibleInterval(containing: selectedDate, mode: .expanded))
        return HStack(alignment: .top, spacing: 6) {
            ForEach(days, id: \.self) { day in
                VStack(alignment: .leading, spacing: 5) {
                    Button(action: { selectedDate = day }) {
                        VStack(alignment: .leading, spacing: 1) {
                            Text(Self.weekdayFormatter.string(from: day).uppercased())
                                .font(.caption2)
                                .foregroundColor(.secondary)
                            Text(Self.dayNumberFormatter.string(from: day))
                                .font(.headline)
                        }
                    }
                    .buttonStyle(.plain)
                    Divider()
                    ScrollView {
                        LazyVStack(alignment: .leading, spacing: 5) {
                            ForEach(items(on: day)) { item in itemRow(item, compact: true) }
                        }
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                .padding(6)
                .background(Foundation.Calendar.current.isDate(day, inSameDayAs: selectedDate) ? Color.accentColor.opacity(0.12) : Color.clear)
                .clipShape(RoundedRectangle(cornerRadius: 8))
            }
        }
    }

    private var monthView: some View {
        let columns = Array(repeating: GridItem(.flexible(), spacing: 4), count: 7)
        return LazyVGrid(columns: columns, spacing: 4) {
            ForEach(Self.orderedWeekdaySymbols, id: \.self) { symbol in
                Text(symbol.uppercased())
                    .font(.caption2)
                    .foregroundColor(.secondary)
                    .frame(maxWidth: .infinity)
            }
            ForEach(monthGridDates, id: \.self) { date in
                monthCell(date)
            }
        }
    }

    private func monthCell(_ date: Date) -> some View {
        let dayItems = items(on: date)
        let isSelected = Foundation.Calendar.current.isDate(date, inSameDayAs: selectedDate)
        let isVisibleMonth = Foundation.Calendar.current.isDate(date, equalTo: selectedDate, toGranularity: .month)
        let hasConflict = dayItems.contains { conflictingItemIDs.contains($0.id) }
        return Button(action: { selectedDate = date }) {
            VStack(spacing: 3) {
                HStack {
                    Text(Self.dayNumberFormatter.string(from: date))
                        .font(.caption.weight(isSelected ? .bold : .regular))
                    Spacer(minLength: 0)
                    if hasConflict {
                        Image(systemName: "exclamationmark.triangle.fill")
                            .font(.caption2)
                            .foregroundColor(.red)
                            .accessibilityLabel("Conflict")
                    }
                }
                HStack(spacing: 2) {
                    ForEach(collectionsPresent(in: dayItems)) { collection in
                        Circle()
                            .fill(nativeColor(collection.color))
                            .frame(width: 5, height: 5)
                    }
                    Spacer(minLength: 0)
                }
                Spacer(minLength: 0)
            }
            .padding(5)
            .frame(maxWidth: .infinity, minHeight: 40, alignment: .topLeading)
            .foregroundColor(isVisibleMonth ? .primary : .secondary.opacity(0.6))
            .background(isSelected ? Color.accentColor.opacity(0.18) : Color.primary.opacity(0.035))
            .clipShape(RoundedRectangle(cornerRadius: 7))
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(Self.accessibleDateFormatter.string(from: date)), \(dayItems.count) Calendar Items")
    }

    private func itemRow(_ item: CalendarOccurrence, compact: Bool = false) -> some View {
        let collection = visibleCollections.first(where: { $0.id == item.collectionId })
        let isConflict = conflictingItemIDs.contains(item.id)
        let row = HStack(spacing: 6) {
            RoundedRectangle(cornerRadius: 2)
                .fill(nativeColor(collection?.color ?? "#8e8e93"))
                .frame(width: 3)
            VStack(alignment: .leading, spacing: 1) {
                Text(item.title)
                    .font(.caption.weight(item.importance == .high ? .bold : .regular))
                    .lineLimit(1)
                if !compact {
                    Text(scheduleLabel(item.schedule))
                        .font(.caption2)
                        .foregroundColor(.secondary)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 0)
            if isConflict {
                Image(systemName: "exclamationmark.triangle.fill")
                    .font(.caption2)
                    .foregroundColor(.red)
                    .accessibilityLabel("Conflict")
            }
        }
        .padding(.vertical, 4)
        .padding(.horizontal, 6)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color.primary.opacity(0.055))
        .clipShape(RoundedRectangle(cornerRadius: 6))

        return Group {
            if canEdit(item) {
                Button(action: { requestEdit(item) }) { row }
                    .buttonStyle(.plain)
            } else {
                row
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(item.title), \(scheduleLabel(item.schedule))\(isConflict ? ", Conflict" : "")")
    }

    private var mode: CalendarViewMode {
        CalendarViewMode(rawValue: requestedMode) ?? .compact
    }

    private var writableCollections: [CalendarCollection] {
        guard sourceRole != nil, source.capabilities.create else { return [] }
        return visibleCollections.filter { $0.allowsWrites && selectedCollectionIDs.contains($0.id) }
    }

    private var capabilityIssue: String? {
        source.capabilities.read ? nil : "The bound Calendar Source does not support reads; choose a readable source"
    }

    private var monthGridDates: [Date] {
        dates(in: CalendarDateNavigation.visibleInterval(containing: selectedDate, mode: .maximized))
    }

    private func conflictIDs(in items: [CalendarOccurrence]) -> Set<String> {
        let intervals = items.compactMap { item -> (CalendarOccurrence, DateInterval)? in
            guard let interval = Self.interval(item.schedule) else { return nil }
            return (item, interval)
        }.sorted { $0.1.start < $1.1.start }
        var active: [(CalendarOccurrence, DateInterval)] = []
        var conflicts = Set<String>()
        for current in intervals {
            active.removeAll { $0.1.end <= current.1.start }
            if !active.isEmpty {
                conflicts.insert(current.0.id)
                active.forEach { conflicts.insert($0.0.id) }
            }
            active.append(current)
        }
        return conflicts
    }

    private func refresh() {
        source.reload()
        visibleCollections = source.collections
        if !loadedBinding {
            if let role = sourceRole {
                selectedCollectionIDs = bindings.collectionIDs(for: role, available: visibleCollections)
            } else {
                selectedCollectionIDs = Set(visibleCollections.map(\.id))
            }
            loadedBinding = true
        } else {
            selectedCollectionIDs.formIntersection(Set(visibleCollections.map(\.id)))
        }
        refreshItems()
    }

    private func scheduleRefresh() {
        guard !refreshPending else { return }
        refreshPending = true
        DispatchQueue.main.async {
            refreshPending = false
            refresh()
        }
    }

    private func resetConfiguration() {
        loadedBinding = false
        if let date = Self.date(configuredSelectedDate) {
            selectedDate = date
        }
        refresh()
    }

    private func refreshItems() {
        let interval = CalendarDateNavigation.visibleInterval(containing: selectedDate, mode: mode)
        let nextItems: [CalendarOccurrence]
        if source.capabilities.read {
            nextItems = source.occurrences(in: interval, collectionIDs: selectedCollectionIDs)
        } else {
            nextItems = []
        }
        visibleItems = nextItems
        conflictingItemIDs = conflictIDs(in: nextItems)
    }

    private func navigate(_ direction: Int) {
        selectedDate = CalendarDateNavigation.moved(selectedDate, direction: direction, mode: mode)
    }

    private func cycleMode() {
        let modes = CalendarViewMode.allCases
        let index = modes.firstIndex(of: mode) ?? 0
        let next = modes[modes.index(after: index) == modes.endIndex ? modes.startIndex : modes.index(after: index)]
        onModeChange?(next.rawValue)
    }

    private func toggleAppearance() {
        calendarAppearance = calendarAppearance == "dark" ? "light" : "dark"
    }

    private func toggle(_ id: String) {
        if selectedCollectionIDs.contains(id) {
            selectedCollectionIDs.remove(id)
        } else {
            selectedCollectionIDs.insert(id)
        }
        if let role = sourceRole {
            do {
                try bindings.saveCollectionIDs(selectedCollectionIDs, for: role)
                errorMessage = nil
            } catch {
                errorMessage = error.localizedDescription
            }
        }
        refreshItems()
    }

    private func requestEdit(_ occurrence: CalendarOccurrence) {
        guard occurrence.isRecurring else {
            editingRequest = editRequest(for: occurrence, scope: .series)
            return
        }
        pendingRecurringOccurrence = occurrence
    }

    private func beginPendingEdit(scope: CalendarMutationScope) {
        guard let occurrence = pendingRecurringOccurrence else { return }
        pendingRecurringOccurrence = nil
        editingRequest = editRequest(for: occurrence, scope: scope)
    }

    private func editRequest(for occurrence: CalendarOccurrence, scope: CalendarMutationScope) -> CalendarItemEditRequest {
        let item: CalendarItem
        if scope == .series {
            item = source.item(id: occurrence.itemID) ?? occurrence.concreteItem()
        } else {
            item = occurrence.concreteItem()
        }
        return CalendarItemEditRequest(
            item: item,
            target: CalendarMutationTarget(
                itemID: occurrence.itemID,
                originalStart: occurrence.originalStart,
                scope: scope
            )
        )
    }

    private func confirmCreate(_ item: CalendarItem) -> String? {
        confirm(.create(item))
    }

    private func confirmUpdate(request: CalendarItemEditRequest, replacement: CalendarItem) -> String? {
        guard request.item.id == replacement.id else { return "Calendar Item identity changed; close the editor and try again" }
        return confirm(.update(replacement, target: request.target))
    }

    private func confirmDelete(_ target: CalendarMutationTarget) -> String? {
        confirm(.delete(target))
    }

    private func confirmCollection(_ collection: CalendarCollection) -> String? {
        do {
            try source.saveCollection(collection)
            selectedCollectionIDs.insert(collection.id)
            if let role = sourceRole { try bindings.saveCollectionIDs(selectedCollectionIDs, for: role) }
            errorMessage = nil
            return nil
        } catch {
            errorMessage = error.localizedDescription
            return error.localizedDescription
        }
    }

    private func confirm(_ intent: CalendarMutationIntent) -> String? {
        do {
            _ = try source.perform(intent)
            errorMessage = nil
            return nil
        } catch {
            errorMessage = error.localizedDescription
            return error.localizedDescription
        }
    }

    private func canEdit(_ item: CalendarOccurrence) -> Bool {
        guard sourceRole != nil, source.capabilities.update else { return false }
        return visibleCollections.first(where: { $0.id == item.collectionId })?.allowsWrites == true
    }

    private func items(on date: Date) -> [CalendarOccurrence] {
        let day = Foundation.Calendar.current.dateInterval(of: .day, for: date)
        return visibleItems.filter { item in
            guard let day, let itemInterval = Self.interval(item.schedule) else { return false }
            return itemInterval.start < day.end && itemInterval.end > day.start
        }
    }

    private func dates(in interval: DateInterval) -> [Date] {
        var dates: [Date] = []
        var date = interval.start
        while date < interval.end {
            dates.append(date)
            guard let next = Foundation.Calendar.current.date(byAdding: .day, value: 1, to: date) else { break }
            date = next
        }
        return dates
    }

    private func collectionsPresent(in items: [CalendarOccurrence]) -> [CalendarCollection] {
        let ids = Set(items.map(\.collectionId))
        return visibleCollections.filter { ids.contains($0.id) }
    }

    private func scheduleLabel(_ schedule: CalendarSchedule) -> String {
        switch schedule {
        case .timed(let start, let end, _):
            guard let startDate = Self.isoDate(start), let endDate = Self.isoDate(end) else { return "Invalid time" }
            return "\(Self.timeFormatter.string(from: startDate))–\(Self.timeFormatter.string(from: endDate))"
        case .allDay: return "All day"
        }
    }

    private func nativeColor(_ value: String) -> Color {
        let normalized = value.lowercased()
        guard normalized.hasPrefix("#") else { return .gray }
        let digits = String(normalized.dropFirst())
        let expanded = digits.count == 3 ? digits.map { "\($0)\($0)" }.joined() : digits
        guard expanded.count == 6 || expanded.count == 8, let number = UInt64(expanded, radix: 16) else { return .gray }
        let red = Double((number >> (expanded.count == 8 ? 24 : 16)) & 0xff) / 255
        let green = Double((number >> (expanded.count == 8 ? 16 : 8)) & 0xff) / 255
        let blue = Double((number >> (expanded.count == 8 ? 8 : 0)) & 0xff) / 255
        let alpha = expanded.count == 8 ? Double(number & 0xff) / 255 : 1
        return Color(red: red, green: green, blue: blue, opacity: alpha)
    }

    private static func interval(_ schedule: CalendarSchedule) -> DateInterval? {
        CalendarOccurrenceExpansion.scheduleInterval(schedule)
    }

    private static func isoDate(_ value: String) -> Date? {
        if let date = isoFormatter.date(from: value) { return date }
        return fractionalISOFormatter.date(from: value)
    }

    private static func date(_ value: String?) -> Date? {
        guard let value else { return nil }
        let formatter = DateFormatter()
        formatter.calendar = Foundation.Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = .current
        formatter.dateFormat = "yyyy-MM-dd"
        formatter.isLenient = false
        guard let parsed = formatter.date(from: value), formatter.string(from: parsed) == value else { return nil }
        return parsed
    }

    private static let isoFormatter = ISO8601DateFormatter()
    private static let fractionalISOFormatter: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions.insert(.withFractionalSeconds)
        return formatter
    }()
    private static let monthYearFormatter = configuredDateFormatter("LLLL yyyy")
    private static let dayFormatter = configuredDateFormatter("EEEE, MMMM d")
    private static let weekdayFormatter = configuredDateFormatter("EEE")
    private static let dayNumberFormatter = configuredDateFormatter("d")
    private static let accessibleDateFormatter = configuredDateFormatter("EEEE, MMMM d, yyyy")
    private static let timeFormatter: DateFormatter = {
        let formatter = DateFormatter()
        formatter.timeStyle = .short
        formatter.dateStyle = .none
        return formatter
    }()
    private static let orderedWeekdaySymbols: [String] = {
        let symbols = Foundation.Calendar.current.shortWeekdaySymbols
        let start = Foundation.Calendar.current.firstWeekday - 1
        return Array(symbols[start...] + symbols[..<start])
    }()

    private static func configuredDateFormatter(_ format: String) -> DateFormatter {
        let formatter = DateFormatter()
        formatter.dateFormat = format
        return formatter
    }
}

private struct CalendarItemEditRequest: Identifiable {
    let item: CalendarItem
    let target: CalendarMutationTarget
    var id: String { "\(target.itemID):\(target.originalStart):\(target.scope.rawValue)" }
}

private struct CalendarCollectionEditor: View {
    let onSave: (CalendarCollection) -> String?

    @Environment(\.dismiss) private var dismiss
    @State private var title = ""
    @State private var color = "#0a84ff"
    @State private var errorMessage: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("New Calendar Collection")
                .font(.title2.weight(.semibold))
            TextField("Name", text: $title)
            Picker("Color", selection: $color) {
                Text("Blue").tag("#0a84ff")
                Text("Purple").tag("#bf5af2")
                Text("Green").tag("#30d158")
                Text("Orange").tag("#ff9f0a")
                Text("Red").tag("#ff453a")
            }
            if let errorMessage { Text(errorMessage).font(.caption).foregroundColor(.red) }
            HStack {
                Spacer()
                Button("Cancel") { dismiss() }
                Button("Create") { save() }
                    .buttonStyle(.borderedProminent)
            }
        }
        .padding()
        .frame(minWidth: 320)
    }

    private func save() {
        let cleanTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanTitle.isEmpty else { errorMessage = "Collection name is required"; return }
        let collection = CalendarCollection(id: UUID().uuidString, title: cleanTitle, color: color)
        if let error = onSave(collection) { errorMessage = error } else { dismiss() }
    }
}

private struct CalendarItemEditor: View {
    let original: CalendarItem?
    let collections: [CalendarCollection]
    let allowsRecurrence: Bool
    let onSave: (CalendarItem) -> String?
    let onDelete: (() -> String?)?

    @Environment(\.dismiss) private var dismiss
    @State private var title: String
    @State private var collectionID: String
    @State private var kind: CalendarItemKind
    @State private var importance: CalendarImportance
    @State private var notes: String
    @State private var location: String
    @State private var allDay: Bool
    @State private var start: Date
    @State private var end: Date
    @State private var timeZone: String
    @State private var recurrenceFrequency: CalendarRecurrenceFrequency?
    @State private var recurrenceInterval: Int
    @State private var recurrenceEndMode: CalendarRecurrenceEndMode
    @State private var recurrenceUntilDate: Date
    @State private var recurrenceCount: Int
    @State private var errorMessage: String?

    init(
        item: CalendarItem?,
        selectedDate: Date,
        collections: [CalendarCollection],
        allowsRecurrence: Bool = true,
        onSave: @escaping (CalendarItem) -> String?,
        onDelete: (() -> String?)?
    ) {
        original = item
        self.collections = collections
        self.allowsRecurrence = allowsRecurrence
        self.onSave = onSave
        self.onDelete = onDelete
        let values = Self.values(item: item, selectedDate: selectedDate)
        _title = State(initialValue: item?.title ?? "")
        _collectionID = State(initialValue: item?.collectionId ?? collections.first?.id ?? "")
        _kind = State(initialValue: item?.kind ?? .event)
        _importance = State(initialValue: item?.importance ?? .normal)
        _notes = State(initialValue: item?.notes ?? "")
        _location = State(initialValue: item?.location ?? "")
        _allDay = State(initialValue: values.allDay)
        _start = State(initialValue: values.start)
        _end = State(initialValue: values.end)
        _timeZone = State(initialValue: values.timeZone)
        _recurrenceFrequency = State(initialValue: item?.recurrence?.frequency)
        _recurrenceInterval = State(initialValue: item?.recurrence?.interval ?? 1)
        switch item?.recurrence?.end {
        case .until(let value):
            _recurrenceEndMode = State(initialValue: .until)
            _recurrenceUntilDate = State(initialValue: Self.date(value) ?? selectedDate)
            _recurrenceCount = State(initialValue: 12)
        case .count(let value):
            _recurrenceEndMode = State(initialValue: .count)
            _recurrenceUntilDate = State(initialValue: selectedDate)
            _recurrenceCount = State(initialValue: value)
        case nil:
            _recurrenceEndMode = State(initialValue: .never)
            _recurrenceUntilDate = State(initialValue: selectedDate)
            _recurrenceCount = State(initialValue: 12)
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(original == nil ? "New Calendar Item" : "Edit Calendar Item")
                .font(.title2.weight(.semibold))
            Form {
                TextField("Title", text: $title)
                Picker("Collection", selection: $collectionID) {
                    ForEach(collections) { Text($0.title).tag($0.id) }
                }
                Picker("Kind", selection: $kind) {
                    Text("Event").tag(CalendarItemKind.event)
                    Text("Appointment").tag(CalendarItemKind.appointment)
                    Text("Time Block").tag(CalendarItemKind.timeBlock)
                }
                Picker("Importance", selection: $importance) {
                    Text("Low").tag(CalendarImportance.low)
                    Text("Normal").tag(CalendarImportance.normal)
                    Text("High").tag(CalendarImportance.high)
                }
                if allowsRecurrence {
                    Picker("Repeat", selection: $recurrenceFrequency) {
                        Text("Never").tag(nil as CalendarRecurrenceFrequency?)
                        ForEach(CalendarRecurrenceFrequency.allCases, id: \.self) { frequency in
                            Text(frequency.title).tag(Optional(frequency))
                        }
                    }
                    if let recurrenceFrequency {
                        TextField(
                            "Repeat interval (\(recurrenceFrequency.unitTitle))",
                            value: $recurrenceInterval,
                            format: .number
                        )
                        Picker("Ends", selection: $recurrenceEndMode) {
                            ForEach(CalendarRecurrenceEndMode.allCases, id: \.self) { mode in
                                Text(mode.title).tag(mode)
                            }
                        }
                        if recurrenceEndMode == .until {
                            DatePicker("End date", selection: $recurrenceUntilDate, displayedComponents: .date)
                        } else if recurrenceEndMode == .count {
                            TextField("Occurrence count", value: $recurrenceCount, format: .number)
                        }
                    }
                }
                Toggle("All day", isOn: $allDay)
                DatePicker("Start", selection: $start, displayedComponents: allDay ? .date : [.date, .hourAndMinute])
                DatePicker("End", selection: $end, displayedComponents: allDay ? .date : [.date, .hourAndMinute])
                TextField("Location", text: $location)
                TextField("Notes", text: $notes)
            }
            if let errorMessage {
                Text(errorMessage).font(.caption).foregroundColor(.red)
            }
            HStack {
                if let onDelete {
                    Button("Delete", role: .destructive) {
                        if let error = onDelete() { errorMessage = error } else { dismiss() }
                    }
                }
                Spacer()
                Button("Cancel") { dismiss() }
                Button("Save") { save() }
                    .buttonStyle(.borderedProminent)
            }
        }
        .padding()
        .frame(minWidth: 380)
    }

    private func save() {
        let cleanTitle = title.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanTitle.isEmpty else { errorMessage = "Title is required"; return }
        guard !collectionID.isEmpty else { errorMessage = "Choose a writable Calendar Collection"; return }
        guard end > start else { errorMessage = "End must be after start"; return }
        if recurrenceFrequency != nil {
            guard recurrenceInterval > 0 else { errorMessage = "Repeat interval must be at least 1"; return }
            if recurrenceEndMode == .count {
                guard recurrenceCount > 0 else { errorMessage = "Occurrence count must be at least 1"; return }
            }
        }
        let schedule: CalendarSchedule
        if allDay {
            let startDay = Foundation.Calendar.current.startOfDay(for: start)
            let selectedEndDay = Foundation.Calendar.current.startOfDay(for: end)
            let endDay = selectedEndDay > startDay
                ? selectedEndDay
                : Foundation.Calendar.current.date(byAdding: .day, value: 1, to: startDay) ?? selectedEndDay
            schedule = .allDay(startDate: Self.dateString(startDay), endDateExclusive: Self.dateString(endDay))
        } else {
            schedule = .timed(
                start: Self.isoFormatter.string(from: start),
                end: Self.isoFormatter.string(from: end),
                timeZone: timeZone
            )
        }
        let recurrenceEnd: CalendarRecurrenceEnd?
        switch recurrenceEndMode {
        case .never: recurrenceEnd = nil
        case .until: recurrenceEnd = .until(date: Self.dateString(recurrenceUntilDate))
        case .count: recurrenceEnd = .count(recurrenceCount)
        }
        let recurrence = recurrenceFrequency.map {
            CalendarRecurrenceRule(frequency: $0, interval: recurrenceInterval, end: recurrenceEnd)
        }
        let item = CalendarItem(
            id: original?.id ?? UUID().uuidString,
            collectionId: collectionID,
            kind: kind,
            title: cleanTitle,
            schedule: schedule,
            notes: notes.isEmpty ? nil : notes,
            location: location.isEmpty ? nil : location,
            importance: importance,
            recurrence: recurrence
        )
        if let error = onSave(item) { errorMessage = error } else { dismiss() }
    }

    private static func values(item: CalendarItem?, selectedDate: Date) -> (allDay: Bool, start: Date, end: Date, timeZone: String) {
        guard let item else {
            let start = Foundation.Calendar.current.date(bySettingHour: 9, minute: 0, second: 0, of: selectedDate) ?? selectedDate
            return (false, start, Foundation.Calendar.current.date(byAdding: .hour, value: 1, to: start) ?? start, TimeZone.current.identifier)
        }
        switch item.schedule {
        case .timed(let start, let end, let timeZone):
            return (false, isoDate(start) ?? selectedDate, isoDate(end) ?? selectedDate, timeZone)
        case .allDay(let startDate, let endDateExclusive):
            return (true, date(startDate) ?? selectedDate, date(endDateExclusive) ?? selectedDate, TimeZone.current.identifier)
        }
    }

    private static func date(_ value: String) -> Date? {
        let formatter = DateFormatter()
        formatter.calendar = Foundation.Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = .current
        formatter.dateFormat = "yyyy-MM-dd"
        formatter.isLenient = false
        return formatter.date(from: value)
    }

    private static func dateString(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.calendar = Foundation.Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = .current
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter.string(from: date)
    }

    private static let isoFormatter = ISO8601DateFormatter()
    private static let fractionalISOFormatter: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions.insert(.withFractionalSeconds)
        return formatter
    }()

    private static func isoDate(_ value: String) -> Date? {
        if let date = isoFormatter.date(from: value) { return date }
        return fractionalISOFormatter.date(from: value)
    }
}

private enum CalendarRecurrenceEndMode: CaseIterable {
    case never
    case until
    case count

    var title: String {
        switch self {
        case .never: return "Never"
        case .until: return "On date"
        case .count: return "After occurrences"
        }
    }
}

private extension CalendarViewMode {
    var title: String {
        switch self {
        case .compact: return "Today"
        case .expanded: return "Week"
        case .maximized: return "Month"
        }
    }

    var unitTitle: String { title.lowercased() }
}

private extension CalendarRecurrenceFrequency {
    var title: String {
        switch self {
        case .daily: return "Daily"
        case .weekly: return "Weekly"
        case .monthly: return "Monthly"
        case .yearly: return "Yearly"
        }
    }

    var unitTitle: String {
        switch self {
        case .daily: return "days"
        case .weekly: return "weeks"
        case .monthly: return "months"
        case .yearly: return "years"
        }
    }
}
