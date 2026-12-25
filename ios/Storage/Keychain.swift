import Foundation
import Security

struct WalkError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

struct KeychainTokens {
    private func query(_ server: String) -> [CFString: Any] {
        [kSecClass: kSecClassGenericPassword,
         kSecAttrService: "LatentMemory.Space",
         kSecAttrAccount: server]
    }

    func save(_ token: String, for server: String) throws {
        let key = query(server)
        let changes: [CFString: Any] = [kSecValueData: Data(token.utf8),
                                        kSecAttrAccessible: kSecAttrAccessibleWhenUnlockedThisDeviceOnly]
        var status = SecItemUpdate(key as CFDictionary, changes as CFDictionary)
        if status == errSecItemNotFound {
            status = SecItemAdd(key.merging(changes) { _, value in value } as CFDictionary, nil)
        }
        guard status == errSecSuccess else { throw WalkError("Couldn't save the session in Keychain (\(status)).") }
    }

    func read(for server: String) throws -> String {
        var key = query(server)
        key[kSecReturnData] = true
        var item: CFTypeRef?
        let status = SecItemCopyMatching(key as CFDictionary, &item)
        if status == errSecItemNotFound { throw WalkError("Sign in again.") }
        guard status == errSecSuccess, let data = item as? Data else {
            throw WalkError("Couldn't read the session from Keychain (\(status)).")
        }
        return String(decoding: data, as: UTF8.self)
    }

    func remove(for server: String) throws {
        let status = SecItemDelete(query(server) as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else {
            throw WalkError("Couldn't remove the session from Keychain.")
        }
    }
}
