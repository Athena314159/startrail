import Foundation
import Security

// One device-local entry. Neither the username nor the password is item metadata.
struct InstagramAccount: Codable, Equatable {
    let username: String
    let password: String
}

struct InstagramKeychain {
    let service: String
    init(service: String = "com.athena314159.startrail.workbench.instagram") {
        self.service = service
    }

    private var key: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: service,
         kSecAttrAccount as String: "instagram.com",
         kSecAttrSynchronizable as String: false]
    }

    struct Failure: Error {
        let status: OSStatus
        var message: String {
            switch status {
            case errSecItemNotFound: return "还没有保存账号。请先点「保存账号」或直接在官网登录。"
            case errSecUserCanceled: return "已取消访问钥匙串。"
            case errSecInteractionNotAllowed: return "请先解锁本机钥匙串。"
            default: return "无法访问本机钥匙串（\(status)）。请直接在官网登录。"
            }
        }
    }

    func save(_ account: InstagramAccount) throws {
        let bytes = try JSONEncoder().encode(account)
        var entry = key
        entry[kSecValueData as String] = bytes
        entry[kSecAttrLabel as String] = "星迹研究台 · Instagram"
        entry[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        var status = SecItemAdd(entry as CFDictionary, nil)
        if status == errSecDuplicateItem {
            status = SecItemUpdate(key as CFDictionary, [kSecValueData as String: bytes] as CFDictionary)
        }
        guard status == errSecSuccess else { throw Failure(status: status) }
    }

    func read() throws -> InstagramAccount {
        var query = key
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        query[kSecReturnData as String] = true
        var value: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &value)
        guard status == errSecSuccess, let bytes = value as? Data else { throw Failure(status: status) }
        return try JSONDecoder().decode(InstagramAccount.self, from: bytes)
    }

    func remove() throws {
        let status = SecItemDelete(key as CFDictionary)
        if status != errSecSuccess && status != errSecItemNotFound { throw Failure(status: status) }
    }
}

enum InstagramOrigin {
    static let home = URL(string: "https://www.instagram.com/")!
    static let login = URL(string: "https://www.instagram.com/accounts/login/")!

    static func allows(_ url: URL) -> Bool {
        url.scheme?.lowercased() == "https" && url.user == nil && url.password == nil &&
        (url.port == nil || url.port == 443) &&
        ["www.instagram.com", "instagram.com"].contains(url.host?.lowercased() ?? "")
    }

    static func canFill(_ url: URL) -> Bool {
        allows(url) && ["/", "/accounts/login", "/accounts/login/"].contains(url.path)
    }
}
