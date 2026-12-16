struct PreviewDiagnostic: Codable, Error {
    let message: String
    let line: Int
    let column: Int
    var path: String?
    var suggestions: [PreviewFix]?
}

struct PreviewFix: Codable {
    let message: String
    let edits: [PreviewFixEdit]
}

struct PreviewFixEdit: Codable {
    let start: Int
    let end: Int
    let replacement: String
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
    var initialState: [String: StateValue]?
    var diagnostics: [PreviewDiagnostic] = []

    enum CodingKeys: String, CodingKey {
        case version, root, initialCount, initialState, diagnostics
    }
}

enum StateValue: Codable {
    case text(String)
    case toggle(Bool)

    init(from decoder: Decoder) throws {
        let value = try decoder.singleValueContainer()
        if let flag = try? value.decode(Bool.self) {
            self = .toggle(flag)
        } else {
            self = .text(try value.decode(String.self))
        }
    }

    func encode(to encoder: Encoder) throws {
        var value = encoder.singleValueContainer()
        switch self {
        case .text(let text): try value.encode(text)
        case .toggle(let flag): try value.encode(flag)
        }
    }
}

struct ViewStyle: Codable {
    var padding: Int?
    var font: String?
    var fontSize: Int?
    var bold: Bool?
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
    var binding: String?
    var style = ViewStyle()
}
