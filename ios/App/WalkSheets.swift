import SwiftUI

struct SheetTitle: View {
    let text: String
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        HStack {
            Text(text).font(.outfit(25, 500)).tracking(-0.7).accessibilityAddTraits(.isHeader)
            Spacer()
            Button { dismiss() } label: {
                Image(systemName: "xmark").font(.system(size: 17))
                    .frame(width: 44, height: 44).contentShape(Circle())
            }.accessibilityLabel("Close").padding(.trailing, -10)
        }
    }
}

struct ContextSheet: View {
    let card: Card
    @State private var contentHeight: CGFloat = 320

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                SheetTitle(text: "Where we left off")
                VStack(alignment: .leading, spacing: 10) {
                    Text(source).font(.outfit(15)).foregroundStyle(Color.mist)
                    if let quote = card.quote {
                        Text("“\(quote)”").font(.outfit(18, 500)).lineSpacing(3)
                            .padding(.leading, 14)
                            .overlay(alignment: .leading) { Color.mist.opacity(0.5).frame(width: 2) }
                    }
                }
                if let reason = card.reason { Text(reason).font(.outfit(18, 420)).lineSpacing(3) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(24)
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { contentHeight = $0 }
        }
        .scrollBounceBehavior(.basedOnSize)
        .presentationDetents([.height(contentHeight)])
    }

    private var source: String {
        let date = try? Date(card.createdAt, strategy: .iso8601.time(includingFractionalSeconds: true))
        return date.map { "\(card.notebook) · \($0.formatted(date: .abbreviated, time: .shortened))" } ?? card.notebook
    }
}

struct QuestionList: View {
    let walk: Walk
    @ObservedObject var store: WalkStore
    @Binding var sheet: Panel?
    @Binding var preparing: Bool
    @State private var selected: Shelf?
    @State private var demos = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let grouped = Dictionary(grouping: walk.available, by: Shelf.init)
        let shelves = grouped.keys.sorted(by: Shelf.ordered)
        let hasSpaceTopics = shelves.contains { !$0.sample }
        let showingDemos = demos || !hasSpaceTopics
        let detail = selected.flatMap { grouped[$0] == nil ? nil : $0 }
        let title = detail.map { $0.sample ? $0.name : walk.source($0) } ?? (showingDemos ? "Demo topics" : "Topics")
        VStack(spacing: 0) {
            HStack(spacing: 6) {
                if detail != nil || (demos && hasSpaceTopics) {
                    Button {
                        if detail != nil { selected = nil } else { demos = false }
                    } label: {
                        Image(systemName: "chevron.left").frame(width: 40, height: 44)
                    }.accessibilityLabel("Back").padding(.leading, -12)
                }
                SheetTitle(text: title)
            }.padding(.horizontal, 24).padding(.top, 22).padding(.bottom, 8)
            ScrollView {
                LazyVStack(spacing: 0) {
                    if let detail {
                        ForEach(grouped[detail] ?? []) { card in
                            Button {
                                walk.choose(card)
                                sheet = nil
                            } label: {
                                HStack(spacing: 16) {
                                    Text(verbatim: card.prompt)
                                        .font(.outfit(19, 430)).multilineTextAlignment(.leading)
                                        .fixedSize(horizontal: false, vertical: true)
                                    Spacer(minLength: 0)
                                    Image(systemName: walk.card?.id == card.id ? "waveform" : "chevron.right")
                                        .foregroundStyle(walk.card?.id == card.id ? Color.mintLeaf : .mist)
                                        .font(.system(size: 14, weight: .medium))
                                }.frame(minHeight: 48).padding(.vertical, 10).contentShape(Rectangle())
                            }
                            .disabled(locked(detail))
                        }
                    } else {
                        ForEach(shelves.filter { $0.sample == showingDemos }) { shelf in
                            let count = grouped[shelf]?.count ?? 0
                            Button { selected = shelf } label: {
                                HStack(spacing: 14) {
                                    Image(systemName: shelf.symbol)
                                        .foregroundStyle(Color.mintLeaf).frame(width: 24)
                                    Text(shelf.sample ? shelf.name : walk.source(shelf))
                                        .font(.outfit(19, 460)).multilineTextAlignment(.leading)
                                    Spacer()
                                    Text("\(count)").font(.outfit(17, 430)).monospacedDigit()
                                        .foregroundStyle(Color.mist)
                                }
                                .frame(minHeight: 51).contentShape(Rectangle())
                            }
                            .accessibilityLabel(walk.source(shelf))
                            .accessibilityValue("\(count) questions")
                        }
                        if !showingDemos && shelves.contains(where: \.sample) {
                            utility("Demo topics", "square.stack") { demos = true }
                                .foregroundStyle(Color.mist)
                        }
                    }
                }
                .padding(.horizontal, 24)
            }
            .id(detail?.name ?? title)
            .scrollBounceBehavior(.basedOnSize)
            if walk.hasDraft { Text("Finish this answer to switch questions.").font(.footnote) }
            if let detail {
                if !locked(detail) && walk.held.isEmpty, let cards = grouped[detail], cards.count > 1 {
                    Button {
                        walk.begin(detail)
                        sheet = nil
                    } label: {
                        HStack(spacing: 12) { Text("Start walk"); Image(systemName: "arrow.right") }
                    }
                    .buttonStyle(ActionStyle())
                    .accessibilityLabel("Start " + walk.source(detail) + " walk")
                    .padding(.horizontal, 24).padding(.vertical, 14)
                }
            } else {
                VStack(spacing: 0) {
                    Divider().padding(.bottom, 6)
                    if !walk.held.isEmpty && walk.card != nil && !walk.hasDraft {
                        utility("Review walk", "checklist") { walk.review(); sheet = nil }
                    }
                    utility("Answer history", "clock.arrow.circlepath", store.recordings.count) { sheet = .history }
                    utility("Personal Space", "arrow.triangle.2.circlepath", store.pendingCount) { sheet = .sync }
                    #if !targetEnvironment(simulator)
                    utility(preparing ? "Cancel speech setup" : "Prepare offline speech", "waveform") {
                        sheet = nil
                        preparing.toggle()
                    }
                    #endif
                }
                .padding(.horizontal, 24)
                .padding(.vertical, 10)
                .foregroundStyle(Color.mist)
            }
        }
        .animation(reduceMotion ? nil : .snappy(duration: 0.2), value: selected)
        .presentationDetents([.fraction(0.86), .large])
    }

    private func locked(_ shelf: Shelf) -> Bool {
        walk.hasDraft || (!walk.held.isEmpty && shelf.sample != walk.shelf.sample)
    }

    private func utility(_ title: String, _ icon: String, _ count: Int = 0, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Image(systemName: icon).frame(width: 24)
                Text(title)
                Spacer()
                if count > 0 { Text("\(count)").foregroundStyle(Color.mintLeaf) }
            }.frame(minHeight: 48).contentShape(Rectangle())
        }
    }
}

extension Shelf {
    var symbol: String {
        if threadID != nil { return "quote.bubble" }
        switch name {
        case "Agent design": return "point.3.connected.trianglepath.dotted"
        case "AT Protocol": return "at"
        case "Databases": return "cylinder.split.1x2"
        case "Everyday puzzles": return "moon.stars"
        case "Networking": return "antenna.radiowaves.left.and.right"
        case "Product sense": return "viewfinder"
        case "Rust": return "gearshape"
        case "System design": return "square.stack.3d.up"
        case "Thinking aloud": return "waveform"
        default: return "book.closed"
        }
    }

    static func ordered(_ a: Shelf, _ b: Shelf) -> Bool {
        if a.sample != b.sample { return !a.sample }
        if a.name != b.name { return a.name.localizedStandardCompare(b.name) == .orderedAscending }
        return (a.threadID ?? "") < (b.threadID ?? "")
    }
}

struct WalkSummary: View {
    let walk: Walk
    @ObservedObject var store: WalkStore
    @Binding var sheet: Panel?
    @State private var selected: Attempt?

    var body: some View {
        let reviewing = !walk.held.isEmpty
        let answers = reviewing ? walk.held : walk.answers
        let waiting = answers.contains(where: store.isPending)
        VStack(spacing: 12) {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if reviewing {
                        Prompt(text: answers.count == 1 ? "One answer" : "\(answers.count) answers")
                        Text(walk.shelf.sample ? "Demo answers stay on this iPhone." :
                            "End the walk to sync your answers to your Space.")
                            .foregroundStyle(Color.mist)
                    } else if answers.isEmpty {
                        Prompt(text: walk.available.isEmpty ? "No questions yet" : "Saved for later")
                    } else {
                        Prompt(text: waiting || walk.shelf.sample ? "On this iPhone" : "Synced to Space")
                        if waiting {
                            Text(store.uploadProblem ?? "Syncs when you’re back online.").foregroundStyle(Color.mist)
                        }
                    }
                    ForEach(answers) { attempt in
                        if let card = walk.lookup(attempt.cardId) {
                            Button { selected = attempt } label: {
                                VStack(alignment: .leading, spacing: 6) {
                                    Text(walk.source(Shelf(card))).font(.outfit(15)).foregroundStyle(Color.mist)
                                    HStack {
                                        Text(card.prompt).multilineTextAlignment(.leading).lineLimit(2)
                                        Spacer()
                                        Image(systemName: "chevron.right").font(.caption)
                                    }
                                    if !reviewing && !waiting && card.readAt != nil { Text("Read by agent").foregroundStyle(Color.mintLeaf) }
                                }
                                .padding(.vertical, 8)
                                .contentShape(Rectangle())
                            }
                        }
                    }
                    if !store.recordings.isEmpty {
                        Button("Recordings for later", systemImage: "waveform") { sheet = .history }
                    }
                }.frame(maxWidth: .infinity, alignment: .leading)
            }
            if let warning = walk.warning { Text(warning).foregroundStyle(Color.peach) }
            if reviewing {
                Button("End walk") { walk.finish() }.buttonStyle(ActionStyle())
                Button("Another question") { sheet = .questions }.frame(minHeight: 44)
            } else if walk.available.contains(where: { Shelf($0) == walk.shelf }) {
                Button("Start another walk") { walk.begin(walk.shelf) }.buttonStyle(ActionStyle())
            } else {
                Button("Choose questions") { sheet = .questions }.buttonStyle(ActionStyle())
            }
        }
        .padding(24)
        .sheet(item: $selected) { attempt in
            SavedAnswer(attempt: attempt, walk: walk, editable: reviewing)
                .presentationBackground(Color.lagoonSheet)
        }
    }
}

private struct SavedAnswer: View {
    let attempt: Attempt
    let walk: Walk
    let editable: Bool
    @Environment(\.dismiss) private var dismiss
    @State private var revised: String?
    @State private var problem: String?
    @State private var confirm = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    if let card = walk.lookup(attempt.cardId) {
                        Text(walk.source(Shelf(card))).foregroundStyle(Color.mist)
                        Prompt(text: card.prompt, compact: true)
                        if let quote = card.quote { Text("“\(quote)”").foregroundStyle(Color.mist) }
                    }
                    if editable {
                        TextField("Answer", text: Binding(get: { revised ?? attempt.transcript },
                                                          set: { revised = $0 }), axis: .vertical)
                            .accessibilityIdentifier("revision")
                    } else { Text(verbatim: attempt.transcript).textSelection(.enabled) }
                    if let reference = walk.lookup(attempt.cardId)?.answer {
                        StudyDisclosure(kind: .reference, source: reference)
                    }
                    if let problem { Text(problem).foregroundStyle(Color.peach) }
                }.frame(maxWidth: .infinity, alignment: .leading).padding(24)
            }
            .scrollDismissesKeyboard(.interactively)
            .navigationTitle("Your answer")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close", systemImage: "xmark") {
                        if revised == nil { dismiss() } else { confirm = true }
                    }
                }
                if editable {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Save changes") {
                            do {
                                if let revised { try walk.store.revise(attempt.id, text: revised) }
                                dismiss()
                            } catch { problem = error.localizedDescription }
                        }
                    }
                }
            }
        }
        .interactiveDismissDisabled(revised != nil)
        .confirmationDialog("Discard changes?", isPresented: $confirm, titleVisibility: .visible) {
            Button("Discard", role: .destructive) { dismiss() }
            Button("Keep editing", role: .cancel) {}
        }
    }
}
