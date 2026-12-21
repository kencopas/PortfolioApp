import Foundation
import CryptoKit
import Security

// A missing key must never silently start a new backup history.
let service = "PortfolioApp.weekly.v1"
let query: [String: Any] = [
    kSecClass as String: kSecClassGenericPassword,
    kSecAttrService as String: service,
    kSecAttrAccount as String: "archive-key"
]
func archiveKey(_ initialize: Bool) throws -> SymmetricKey {
    var lookup = query
    lookup[kSecReturnData as String] = true
    var item: CFTypeRef?
    let result = SecItemCopyMatching(lookup as CFDictionary, &item)
    if result == errSecSuccess, let data = item as? Data, data.count == 32 {
        return SymmetricKey(data: data)
    }
    guard initialize, result == errSecItemNotFound else { throw NSError(domain: NSOSStatusErrorDomain, code: Int(result)) }
    let key = SymmetricKey(size: .bits256)
    var entry = query
    entry[kSecValueData as String] = key.withUnsafeBytes { Data($0) }
    let status = SecItemAdd(entry as CFDictionary, nil)
    guard status == errSecSuccess else { throw NSError(domain:NSOSStatusErrorDomain, code:Int(status)) }
    return key
}
do {
    let command = CommandLine.arguments.last!
    let key = try archiveKey(command == "init")
    if command == "init" { exit(0) }
    let input = FileHandle.standardInput.readDataToEndOfFile()
    switch command {
    case "seal":
        let sealed = try AES.GCM.seal(input, using:key)
        guard try AES.GCM.open(sealed, using:key) == input else { exit(1) }
        FileHandle.standardOutput.write(sealed.combined!)
    case "open":
        let data = try AES.GCM.open(AES.GCM.SealedBox(combined:input), using:key)
        FileHandle.standardOutput.write(data)
    default: exit(2)
    }
} catch {
    fputs("Archive or login Keychain unavailable.\n", stderr)
    exit(1)
}
