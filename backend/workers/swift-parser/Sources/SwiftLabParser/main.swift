import Foundation

let source = FileHandle.standardInput.readDataToEndOfFile()
let response: Preview
if CommandLine.arguments.contains("--project") {
    if let request = try? JSONDecoder().decode(PreviewRequest.self, from: source) {
        response = parseProjectPreview(request)
    } else {
        response = Preview(diagnostics: [PreviewDiagnostic(message: "Invalid project preview request.", line: 1, column: 1)])
    }
} else {
    response = parsePreview(String(decoding: source, as: UTF8.self))
}
let data = try JSONEncoder().encode(response)
try FileHandle.standardOutput.write(contentsOf: data)
