import Foundation

let source = FileHandle.standardInput.readDataToEndOfFile()
let response = parsePreview(String(decoding: source, as: UTF8.self))
let data = try JSONEncoder().encode(response)
try FileHandle.standardOutput.write(contentsOf: data)
