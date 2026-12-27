import Foundation
import Security

@main
struct CheckInstagram {
    static func main() throws {
        for value in ["https://instagram.com/", "https://www.instagram.com/accounts/login/?next=%2F"] {
            precondition(InstagramOrigin.canFill(URL(string: value)!))
        }
        for value in ["https://www.instagram.com/challenge/", "https://www.instagram.com/accounts/login/two_factor/",
                      "https://www.instagram.com/accounts/edit/", "https://www.instagram.com/accounts/password/reset/"] {
            let url = URL(string: value)!
            precondition(InstagramOrigin.allows(url))
            precondition(!InstagramOrigin.canFill(url))
        }
        for value in ["https://www.instagram.com.example.org/", "https://example.org@www.instagram.com/",
                      "http://www.instagram.com/", "https://www.instagram.com:444/", "https://example.com/", "file:///"] {
            precondition(!InstagramOrigin.allows(URL(string: value)!))
        }
        print("PASS: Instagram origin and login-only restrictions")
        guard CommandLine.arguments.contains("--temporary-keychain") else { return }
        let vault = InstagramKeychain(service: "startrail.test."+UUID().uuidString)
        defer { try? vault.remove() }
        do {
            for i in 1...2 {
                let data = InstagramAccount(username: "test-\(i)", password: UUID().uuidString)
                try vault.save(data)
                let stored = try vault.read()
                precondition(data == stored)
            }
            try vault.remove()
            do {
                _ = try vault.read()
                fatalError("temporary record not removed")
            } catch let error as InstagramKeychain.Failure {
                precondition(error.status == errSecItemNotFound)
            }
            print("PASS: create, update, read, delete unique temporary Keychain item")
        } catch let error as InstagramKeychain.Failure {
            print(error.message)
            exit(1)
        }
    }
}
