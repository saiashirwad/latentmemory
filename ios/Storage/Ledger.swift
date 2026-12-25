import Foundation
import SQLite3

/// Keep the draft independent of history. Saving a keystroke rewrites one row,
/// while submitting moves the draft to the outbox in a single transaction.
final class Ledger {
    private var db: OpaquePointer?

    init(directory: URL) throws {
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let file = directory.appending(path: "walks.sqlite")
        guard sqlite3_open(file.path, &db) == SQLITE_OK else {
            let error = failure()
            sqlite3_close(db)
            db = nil
            throw error
        }
        try run("CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
        try run("CREATE TABLE IF NOT EXISTS cards (server TEXT, id TEXT, json TEXT NOT NULL, PRIMARY KEY(server,id))")
        try run("CREATE TABLE IF NOT EXISTS drafts (server TEXT PRIMARY KEY, json TEXT NOT NULL)")
        try run("CREATE TABLE IF NOT EXISTS recordings (server TEXT, file TEXT PRIMARY KEY, json TEXT NOT NULL)")
        try run("CREATE TABLE IF NOT EXISTS attempts (server TEXT, id TEXT PRIMARY KEY, json TEXT NOT NULL, pending INTEGER NOT NULL)")
    }

    deinit { sqlite3_close(db) }

    func transaction(_ write: () throws -> Void) throws {
        try run("BEGIN IMMEDIATE")
        do {
            try write()
            try run("COMMIT")
        } catch {
            _ = try? run("ROLLBACK")
            throw error
        }
    }

    private func failure() -> NSError {
        let detail = String(cString: sqlite3_errmsg(db))
        return NSError(domain: "WalkStore", code: Int(sqlite3_errcode(db)),
                       userInfo: [NSLocalizedDescriptionKey: "Local storage error. \(detail)"])
    }

    @discardableResult
    func run(_ sql: String, _ values: String...) throws -> [String] {
        var statement: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else { throw failure() }
        defer { sqlite3_finalize(statement) }
        let copy = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
        for (index, value) in values.enumerated() {
            guard sqlite3_bind_text(statement, Int32(index + 1), value, -1, copy) == SQLITE_OK else { throw failure() }
        }
        var rows: [String] = []
        while true {
            switch sqlite3_step(statement) {
            case SQLITE_ROW:
                guard let text = sqlite3_column_text(statement, 0) else { throw failure() }
                rows.append(String(cString: text))
            case SQLITE_DONE: return rows
            default: throw failure()
            }
        }
    }
}
