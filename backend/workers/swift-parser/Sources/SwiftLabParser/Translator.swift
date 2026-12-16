import SwiftParser
import SwiftParserDiagnostics
import SwiftSyntax

func parsePreview(_ source: String) -> Preview {
    let document = PreviewDocument(source: source, path: nil)
    return translatePreview(entry: document, documents: [document])
}

func parseProjectPreview(_ request: PreviewRequest) -> Preview {
    let paths = Set(request.files.map(\.path))
    guard !request.files.isEmpty, request.files.count <= 256, paths.count == request.files.count,
          request.files.allSatisfy({ !$0.path.isEmpty && $0.path.utf8.count <= 2048 }),
          paths.contains(request.entry) else {
        return Preview(diagnostics: [PreviewDiagnostic(message: "Select a Swift entry file and up to 256 unique sources.", line: 1, column: 1)])
    }
    let documents = request.files.map { PreviewDocument(source: $0.source, path: $0.path) }
    guard let entry = documents.first(where: { $0.path == request.entry }) else {
        return Preview(diagnostics: [PreviewDiagnostic(message: "The preview entry file is missing.", line: 1, column: 1)])
    }
    return translatePreview(entry: entry, documents: documents)
}

private func translatePreview(entry: PreviewDocument, documents: [PreviewDocument]) -> Preview {
    var issues: [PreviewDiagnostic] = []
    for document in [entry] + documents.filter({ $0 !== entry }) {
        issues.append(contentsOf: document.syntaxIssues(limit: 20 - issues.count))
        if issues.count >= 20 { break }
    }
    guard issues.isEmpty else { return Preview(diagnostics: issues) }

    let translator = Translator(entry: entry, documents: documents)
    do {
        return try translator.translate()
    } catch let error as PreviewDiagnostic {
        return Preview(diagnostics: [error])
    } catch {
        return Preview(diagnostics: [entry.diagnostic("Unable to translate this source.", at: entry.tree.position)])
    }
}

private final class PreviewDocument {
    let path: String?
    let tree: SourceFileSyntax
    private let source: String
    private let lines: [Substring]
    private let locations: SourceLocationConverter

    init(source: String, path: String?) {
        self.path = path
        self.source = source
        let parsed = Parser.parse(source: source)
        tree = parsed
        lines = source.split(omittingEmptySubsequences: false, whereSeparator: \.isNewline)
        locations = SourceLocationConverter(fileName: path ?? "ContentView.swift", tree: parsed)
    }

    func diagnostic(_ message: String, at position: AbsolutePosition) -> PreviewDiagnostic {
        let location = locations.location(for: position)
        let column = lines.indices.contains(location.line - 1)
            ? String(decoding: lines[location.line - 1].utf8.prefix(max(0, location.column - 1)), as: UTF8.self).utf16.count + 1
            : location.column
        return PreviewDiagnostic(message: message, line: location.line, column: column, path: path)
    }

    func syntaxIssues(limit: Int) -> [PreviewDiagnostic] {
        let utf8 = source.utf8
        func offset(_ position: AbsolutePosition) -> Int {
            String(decoding: utf8.prefix(position.utf8Offset), as: UTF8.self).utf16.count
        }
        return ParseDiagnosticsGenerator.diagnostics(for: tree).prefix(limit).map {
            var issue = diagnostic($0.message, at: $0.position)
            let suggestions = $0.fixIts.map { fix in
                PreviewFix(message: fix.message.message, edits: fix.edits.map { edit in
                    PreviewFixEdit(start: offset(edit.range.lowerBound), end: offset(edit.range.upperBound), replacement: edit.replacement)
                })
            }
            issue.suggestions = suggestions.isEmpty ? nil : suggestions
            return issue
        }
    }
}

private final class Translator {
    private struct ViewDefinition {
        let declaration: StructDeclSyntax
        let document: PreviewDocument
    }
    private let entry: PreviewDocument
    private var document: PreviewDocument
    private var views: [String: [ViewDefinition]] = [:]
    private var validated: Set<ObjectIdentifier> = []
    private var visiting: Set<String> = []
    private var initialCount: Int?
    private var initialState: [String: StateValue] = [:]
    private var nodeCount = 0

    init(entry: PreviewDocument, documents: [PreviewDocument]) {
        self.entry = entry
        document = entry
        validated.insert(ObjectIdentifier(entry))
        for source in documents {
            for statement in source.tree.statements {
                guard let declaration = statement.item.as(StructDeclSyntax.self),
                      declaration.attributes.isEmpty, declaration.modifiers.isEmpty,
                      declaration.genericParameterClause == nil, declaration.genericWhereClause == nil,
                      let inheritance = declaration.inheritanceClause,
                      tokens(inheritance) == [":", "View"] else { continue }
                views[declaration.name.text, default: []].append(ViewDefinition(declaration: declaration, document: source))
            }
        }
    }

    private func unsupported(_ message: String, _ node: some SyntaxProtocol) -> PreviewDiagnostic {
        document.diagnostic(message, at: node.positionAfterSkippingLeadingTrivia)
    }

    func translate() throws -> Preview {
        let candidates = views.values.flatMap { $0 }.filter { $0.document === entry }
        let root = candidates.first { $0.declaration.name.text == "ContentView" } ??
            candidates.min { $0.declaration.position < $1.declaration.position }
        guard let root else { throw unsupported("Define a struct conforming to View in the selected file.", entry.tree) }
        let view = try translateDefinition(root, depth: 0, allowState: true)
        return Preview(root: view, initialCount: initialCount, initialState: initialState.isEmpty ? nil : initialState)
    }

    private func translateDefinition(_ definition: ViewDefinition, depth: Int, allowState: Bool = false) throws -> ViewNode {
        let previous = document
        document = definition.document
        defer { document = previous }

        if validated.insert(ObjectIdentifier(document)).inserted,
           let issue = document.syntaxIssues().first {
            throw issue
        }
        let view = definition.declaration
        let name = view.name.text
        guard visiting.insert(name).inserted else {
            throw unsupported("Recursive view \(name) cannot be previewed.", view)
        }
        defer { visiting.remove(name) }

        var body: CodeBlockItemListSyntax?
        for member in view.memberBlock.members {
            guard let variable = member.decl.as(VariableDeclSyntax.self),
                  variable.bindingSpecifier.text == "var",
                  variable.bindings.count == 1,
                  let binding = variable.bindings.first else {
                throw unsupported("Only var body and @State private var count are supported here.", member)
            }
            if variable.attributes.isEmpty, variable.modifiers.isEmpty,
               tokens(binding.pattern) == ["body"], let annotation = binding.typeAnnotation,
               tokens(annotation.type) == ["some", "View"], binding.initializer == nil,
               let accessors = binding.accessorBlock, case .getter(let items) = accessors.accessors,
               body == nil {
                body = items
            } else if allowState, tokens(variable.attributes) == ["@", "State"],
                      variable.modifiers.isEmpty || tokens(variable.modifiers) == ["private"],
                      binding.typeAnnotation == nil, binding.accessorBlock == nil, let value = binding.initializer?.value,
                      let name = binding.pattern.as(IdentifierPatternSyntax.self)?.identifier.text {
                try declareState(name, value: value)
            } else {
                throw unsupported(allowState ? "Use var body: some View and @State properties with supported literal values."
                    : "Reusable preview views support only var body: some View.", variable)
            }
        }

        guard let body, body.count == 1, let item = body.first,
              let expression = item.item.as(ExprSyntax.self) else {
            throw unsupported("The body must contain exactly one supported root view.", view)
        }
        return try translateView(expression, depth: depth)
    }

    private func translateView(_ expression: ExprSyntax, depth: Int) throws -> ViewNode {
        guard depth < 32, nodeCount < 256 else {
            throw unsupported("The preview exceeds its view size or nesting limit.", expression)
        }
        nodeCount += 1
        guard let call = expression.as(FunctionCallExprSyntax.self),
              call.additionalTrailingClosures.isEmpty else {
            throw unsupported("Expected a call to a supported SwiftUI view.", expression)
        }

        if let member = call.calledExpression.as(MemberAccessExprSyntax.self), let base = member.base {
            var node = try translateView(base, depth: depth + 1)
            try applyModifier(call, name: member.declName.baseName.text, to: &node.style)
            return node
        }

        guard let name = call.calledExpression.as(DeclReferenceExprSyntax.self)?.baseName.text else {
            throw unsupported("Use an unqualified SwiftUI component name.", call)
        }
        switch name {
        case "VStack", "HStack", "ZStack", "ScrollView":
            guard let closure = call.trailingClosure, closure.signature == nil else {
                throw unsupported("A stack needs a trailing closure containing supported views.", call)
            }
            let spacing: Int
            if call.arguments.isEmpty {
                spacing = name == "ZStack" ? 0 : 8
            } else if name == "VStack" || name == "HStack",
                      call.arguments.count == 1, let argument = call.arguments.first, argument.label?.text == "spacing" {
                spacing = try integer(argument.expression, range: 0...400)
            } else {
                throw unsupported("Only VStack and HStack support a spacing: argument.", call)
            }
            let children = try closure.statements.map { item in
                guard let child = item.item.as(ExprSyntax.self) else {
                    throw unsupported("A stack can only contain supported view expressions.", item)
                }
                return try translateView(child, depth: depth + 1)
            }
            return ViewNode(type: name, spacing: spacing, children: children)
        case "Spacer", "Divider":
            guard call.arguments.isEmpty, call.trailingClosure == nil else {
                throw unsupported("\(name)() supports an empty argument list.", call)
            }
            return ViewNode(type: name)
        case "Text":
            guard call.trailingClosure == nil else {
                throw unsupported("Text only accepts a string literal.", call)
            }
            let argument = try singleArgument(call)
            let identifier = tokens(argument).joined()
            let parts: [TextPart]
            if visiting.count == 1, case .text? = initialState[identifier] {
                parts = [TextPart(state: identifier)]
            } else {
                parts = try textParts(argument, allowState: visiting.count == 1)
            }
            return ViewNode(type: name, parts: parts)
        case "Button":
            guard let closure = call.trailingClosure, closure.signature == nil else {
                throw unsupported("Button needs a trailing action closure.", call)
            }
            let parts = try textParts(singleArgument(call), allowState: false)
            return ViewNode(type: name, title: parts.compactMap(\.literal).joined(),
                            increment: try buttonIncrement(closure))
        case "TextField", "Toggle":
            guard visiting.count == 1, call.arguments.count == 2, call.trailingClosure == nil,
                  let title = call.arguments.first, title.label == nil, let binding = call.arguments.last,
                  binding.label?.text == (name == "TextField" ? "text" : "isOn") else {
                throw unsupported("Use a literal title and a state binding on the entry view.", call)
            }
            let reference = tokens(binding.expression).joined()
            let identifier = String(reference.dropFirst())
            guard reference.hasPrefix("$"), let state = initialState[identifier] else {
                throw unsupported("Use a binding to a declared @State property.", binding)
            }
            switch (name, state) {
            case ("TextField", .text), ("Toggle", .toggle): break
            default: throw unsupported("This control's state type does not match its binding.", binding)
            }
            let parts = try textParts(title.expression, allowState: false)
            return ViewNode(type: name, title: parts.compactMap(\.literal).joined(), binding: identifier)
        default:
            if let definitions = views[name] {
                guard definitions.count == 1, let definition = definitions.first else {
                    throw unsupported("More than one preview view is named \(name).", call.calledExpression)
                }
                guard call.arguments.isEmpty, call.trailingClosure == nil else {
                    throw unsupported("Reusable preview views must be called without arguments.", call)
                }
                return try translateDefinition(definition, depth: depth + 1)
            }
            throw unsupported("\(name) is not supported in the preview.", call.calledExpression)
        }
    }

    private func declareState(_ name: String, value: ExprSyntax) throws {
        let scalars = name.utf8
        let letters = { (value: UInt8) in (65...90).contains(value) || (97...122).contains(value) || value == 95 }
        guard let first = scalars.first, letters(first), scalars.count <= 64,
              scalars.allSatisfy({ letters($0) || (48...57).contains($0) }),
              name != "__proto__", name != "constructor", name != "prototype",
              initialState[name] == nil, name != "count" || initialCount == nil else {
            throw unsupported("Use a unique, simple identifier for preview state.", value)
        }
        if name == "count" {
            initialCount = try integer(value, range: -1_000_000...1_000_000)
        } else if let flag = value.as(BooleanLiteralExprSyntax.self) {
            initialState[name] = .toggle(flag.literal.text == "true")
        } else {
            let parts = try textParts(value, allowState: false)
            initialState[name] = .text(parts.compactMap(\.literal).joined())
        }
    }

    private func buttonIncrement(_ closure: ClosureExprSyntax) throws -> Int? {
        if closure.statements.isEmpty { return nil }
        let action = tokens(closure.statements)
        if visiting.count == 1, initialCount != nil, closure.statements.count == 1, action.count == 3,
           action[0] == "count", ["+=", "-="].contains(action[1]),
           let amount = Int(action[2]), (0...1_000_000).contains(amount) {
            return action[1] == "+=" ? amount : -amount
        }
        throw unsupported("Button actions support an empty body, count += N, or count -= N.", closure.statements)
    }

    private func applyModifier(_ call: FunctionCallExprSyntax, name: String, to style: inout ViewStyle) throws {
        guard call.trailingClosure == nil else { throw unsupported("This modifier takes no closure.", call) }

        switch name {
        case "padding":
            if call.arguments.isEmpty {
                style.padding = 16
            } else {
                style.padding = try integer(singleArgument(call), range: 0...400)
            }
        case "cornerRadius":
            style.cornerRadius = try integer(singleArgument(call), range: 0...400)
        case "font":
            let argument = try singleArgument(call)
            if let system = argument.as(FunctionCallExprSyntax.self),
               tokens(system.calledExpression) == [".", "system"] {
                guard system.arguments.count == 1, system.trailingClosure == nil,
                      system.additionalTrailingClosures.isEmpty,
                      let size = system.arguments.first, size.label?.text == "size" else {
                    throw unsupported("Use .system(size:) with one integer size.", argument)
                }
                style.fontSize = try integer(size.expression, range: 1...400)
                style.font = nil
            } else {
                style.font = try memberName(argument, allowed: ["body", "title", "title2", "title3", "headline", "caption", "largeTitle"])
                style.fontSize = nil
            }
        case "bold":
            guard call.arguments.isEmpty else { throw unsupported("Use .bold() without arguments.", call) }
            style.bold = true
        case "foregroundColor", "foregroundStyle", "background":
            let color = try memberName(singleArgument(call), allowed: ["blue", "indigo", "orange", "red", "green", "gray", "white", "black"])
            if name == "background" { style.background = color } else { style.foregroundColor = color }
        default:
            throw unsupported("Modifier .\(name) is not supported in the preview.", call.calledExpression)
        }
    }

    private func singleArgument(_ call: FunctionCallExprSyntax) throws -> ExprSyntax {
        guard call.arguments.count == 1, let argument = call.arguments.first, argument.label == nil else {
            throw unsupported("Expected one unlabeled argument.", call)
        }
        return argument.expression
    }

    private func memberName(_ node: ExprSyntax, allowed: Set<String>) throws -> String {
        let parts = tokens(node)
        guard parts.count == 2, parts[0] == ".", allowed.contains(parts[1]) else {
            throw unsupported("Expected one of \(allowed.sorted().map { ".\($0)" }.joined(separator: ", ")).", node)
        }
        return parts[1]
    }

    private func integer(_ node: ExprSyntax, range: ClosedRange<Int>) throws -> Int {
        let parts = tokens(node)
        let signed = parts.count == 2 && parts[0] == "-"
        guard (parts.count == 1 || signed),
              let digits = parts.last, digits.utf8.allSatisfy({ (48...57).contains($0) }),
              let value = Int(parts.joined()), range.contains(value) else {
            throw unsupported("Expected a decimal integer from \(range.lowerBound) to \(range.upperBound).", node)
        }
        return value
    }

    private func textParts(_ expression: ExprSyntax, allowState: Bool) throws -> [TextPart] {
        guard let literal = expression.as(StringLiteralExprSyntax.self),
              literal.openingPounds == nil, literal.openingQuote.text == "\"" else {
            throw unsupported("Expected a single-line, double-quoted string.", expression)
        }
        return try literal.segments.map { segment in
            if let text = segment.as(StringSegmentSyntax.self), !text.content.text.contains("\\") {
                return TextPart(literal: text.content.text)
            }
            if let interpolation = segment.as(ExpressionSegmentSyntax.self), allowState {
                let expressions = tokens(interpolation.expressions)
                if expressions.count == 1, let name = expressions.first,
                   (name == "count" && initialCount != nil) || initialState[name] != nil {
                    return TextPart(state: name)
                }
            }
            throw unsupported("Text supports plain strings and interpolation of a declared preview state property.", segment)
        }
    }

    private func tokens(_ node: some SyntaxProtocol) -> [String] {
        node.tokens(viewMode: .sourceAccurate).map(\.text)
    }
}
