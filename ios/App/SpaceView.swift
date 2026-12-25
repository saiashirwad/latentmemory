import SwiftUI

struct SpaceView: View {
    @ObservedObject var store: WalkStore
    let walk: Walk
    @Environment(\.dismiss) private var dismiss
    @State private var handle = ""
    @State private var busy = false
    @State private var reauthorize = false
    @State private var notice: String?
    @State private var problem: String?
    @State private var confirmSignOut = false

    private var connected: Bool { !store.server.isEmpty }
    private var working: Bool { busy || store.syncing || store.isUploading }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                SheetTitle(text: "Personal Space")
                if connected && !reauthorize { account } else { signIn }
                if let error = problem ?? store.uploadProblem {
                    Text(error).foregroundStyle(Color.peach).accessibilityIdentifier("spaceProblem")
                } else if store.cacheConflict {
                    Text("Some entries changed in your Space. This iPhone kept its originals.")
                        .foregroundStyle(Color.peach)
                } else if let notice {
                    Text(notice).foregroundStyle(Color.mintLeaf)
                }
                if working { ProgressView().frame(maxWidth: .infinity) }
            }
            .font(.outfit(17))
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(24)
            .disabled(working)
        }
        .scrollDismissesKeyboard(.interactively)
        .interactiveDismissDisabled(busy)
        .presentationDetents([.medium, .large])
        .onAppear { handle = store.account ?? "" }
    }

    private var signIn: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text("Use your Bluesky or AT Protocol account to get questions from your agent.")
            HStack(spacing: 8) {
                Image(systemName: "at").foregroundStyle(Color.mist)
                TextField("you.bsky.social", text: $handle)
                    .accessibilityLabel("Account handle")
                    .textContentType(.username)
                    .keyboardType(.URL)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .submitLabel(.go)
                    .onSubmit(login)
            }
            .padding(16).background(Color.dock, in: RoundedRectangle(cornerRadius: 16))
            Button("Sign in", action: login)
                .buttonStyle(ActionStyle())
                .disabled(handle.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            Text("This opens or creates a personal Space. Your host can read synced text. Audio and demo answers stay here.")
                .font(.outfit(15)).foregroundStyle(Color.mist)
            if connected { Button("Cancel") { reauthorize = false; problem = nil } }
        }
    }

    private var account: some View {
        VStack(alignment: .leading, spacing: 20) {
            VStack(alignment: .leading, spacing: 6) {
                Text(store.account.map { "@" + $0 } ?? store.server)
                    .font(.outfit(22, 500)).textSelection(.enabled)
                if let time = store.lastSync {
                    Text("Synced \(time.formatted(.relative(presentation: .named)))")
                        .font(.outfit(15)).foregroundStyle(Color.mist)
                }
            }
            if store.pendingCount > 0 {
                Text("\(store.pendingCount) waiting to sync").foregroundStyle(Color.peach)
            }
            Button("Sync now") {
                perform {
                    defer { walk.refreshAfterSync() }
                    try await store.sync()
                    notice = countText
                }
            }.buttonStyle(ActionStyle())
            Text("Only finished walks sync. Audio and demo answers stay here.")
                .font(.outfit(15)).foregroundStyle(Color.mist)
            HStack {
                Button("Sign in again") { reauthorize = true; problem = nil; notice = nil }
                Spacer()
                Button("Sign out") { confirmSignOut = true }
                    .foregroundStyle(Color.peach)
                    .confirmationDialog(store.pendingCount > 0 ?
                                        "Waiting answers stay here. Sign in with this account again to send them." :
                                        "Offline copies stay on this iPhone until you delete the app.",
                                        isPresented: $confirmSignOut, titleVisibility: .visible) {
                        Button("Sign out", role: .destructive) {
                            perform {
                                try store.signOut(keepPending: true)
                                walk.restore()
                                handle = ""
                            }
                        }
                    }
            }
        }
    }

    private var countText: String {
        let count = walk.available.filter { !$0.sample }.count
        switch count {
        case 0: return "Ask your agent to leave a question."
        case 1: return "1 question ready"
        default: return "\(count) questions ready"
        }
    }

    private func login() {
        let name = handle.trimmingCharacters(in: .whitespacesAndNewlines).drop(while: { $0 == "@" })
        guard !name.isEmpty else { return }
        perform {
            let auth = try await ATAuth.login(handle: String(name))
            let previous = store.server
            do { try await store.connect(auth) }
            catch {
                if previous != auth.did { try? ATAuth.forget(did: auth.did) }
                throw error
            }
            if previous != auth.did { walk.restore() }
            walk.refreshAfterSync()
            reauthorize = false
            if walk.available.contains(where: { !$0.sample }) { dismiss() }
            else { notice = countText }
        }
    }

    private func perform(_ action: @escaping @MainActor () async throws -> Void) {
        guard !working else { return }
        busy = true
        problem = nil
        notice = nil
        Task { @MainActor in
            defer { busy = false }
            do { try await action() } catch { problem = error.localizedDescription }
        }
    }
}
