struct PreviewDiagnostic: Codable, Error {
    let message: String
    let line: Int
    let column: Int
    var path: String?
}

struct PreviewSource: Decodable {
    let path: String
    let source: String
}

struct PreviewRequest: Decodable {
    let entry: String
    let files: [PreviewSource]
}

struct Preview: Codable {
    let version = 1
    var root: ViewNode?
    var initialCount: Int?
    var diagnostics: [PreviewDiagnostic] = []

    enum CodingKeys: String, CodingKey {
        case version, root, initialCount, diagnostics
    }
}

struct ViewStyle: Codable {
    var padding: Int?
    var font: String?
    var foregroundColor: String?
    var background: String?
    var cornerRadius: Int?
}

struct TextPart: Codable {
    var literal: String?
    var state: String?
}

struct ViewNode: Codable {
    let type: String
    var spacing: Int?
    var children: [ViewNode]?
    var parts: [TextPart]?
    var title: String?
    var increment: Int?
    var style = ViewStyle()
}
