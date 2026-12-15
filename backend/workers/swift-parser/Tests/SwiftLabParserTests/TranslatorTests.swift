import Testing
@testable import SwiftLabParser

@Test func projectResolvesReferencedViewsAndReportsTheirFiles() throws {
    let entry = PreviewSource(path: "App/ContentView.swift", source: """
        import SwiftUI
        struct ContentView: View {
            var body: some View { Detail() }
        }
        #Preview { ContentView() }
        """)
    let detailPath = "App/Views/Detail.swift"
    let detail = PreviewSource(path: detailPath, source: """
        struct Detail: View {
            var body: some View { Text("From another file").font(.headline) }
        }
        """)
    let result = parseProjectPreview(PreviewRequest(entry: entry.path, files: [entry, detail]))
    let root = try #require(result.root)
    #expect(result.diagnostics.isEmpty)
    #expect(root.parts?.first?.literal == "From another file")

    let unsupported = PreviewSource(path: detailPath, source: """
        struct Detail: View {
            var body: some View { Slider() }
        }
        """)
    let failure = parseProjectPreview(PreviewRequest(entry: entry.path, files: [entry, unsupported]))
    let diagnostic = try #require(failure.diagnostics.first)
    #expect(diagnostic.path == detailPath)
    #expect(diagnostic.line == 2)
    #expect(diagnostic.message.contains("Slider"))
}

@Test func projectRejectsRecursiveViews() {
    let entry = PreviewSource(path: "ContentView.swift", source: """
        struct ContentView: View {
            var body: some View { ContentView() }
        }
        """)
    let result = parseProjectPreview(PreviewRequest(entry: entry.path, files: [entry]))
    #expect(result.root == nil)
    #expect(result.diagnostics.first?.message.contains("Recursive view") == true)
}

@Test func counterTranslates() throws {
    let result = parsePreview(#"""
        import SwiftUI
        struct ContentView: View {
            @State private var count = -3
            var body: some View {
                VStack(spacing: 20) {
                    Text("Total: \(count)").font(.title)
                    HStack { Button("+") { count += 2 }; Button("-") { count -= 1 } }
                }.padding()
            }
        }
        """#)
    #expect(result.diagnostics.isEmpty)
    let root = try #require(result.root)
    #expect(result.initialCount == -3)
    #expect(root.type == "VStack")
    #expect(root.spacing == 20)
    #expect(root.style.padding == 16)
    let text = try #require(root.children?.first?.parts)
    #expect(text.compactMap(\.literal).joined() == "Total: ")
    #expect(text.compactMap(\.state) == ["count"])
    #expect(root.children?.last?.children?.first?.increment == 2)
    #expect(root.children?.last?.children?.last?.increment == -1)
}

@Test func unsupportedComponentReportsItsPosition() throws {
    let result = parsePreview("""
        import SwiftUI
        struct ContentView: View {
            var body: some View {
                VStack {
                    Slider()
                }
            }
        }
        """)
    let issue = try #require(result.diagnostics.first)
    #expect(result.root == nil)
    #expect(issue.line == 5)
    #expect(issue.column == 13)
    #expect(issue.message.contains("Slider"))
}

@Test func syntaxErrorsAndArbitraryActionsAreRejected() {
    #expect(!parsePreview("struct Broken: View {").diagnostics.isEmpty)
    let action = parsePreview("""
        struct ContentView: View {
            var body: some View { Button("Go") { print("Hi") } }
        }
        """)
    #expect(action.root == nil)
    #expect(action.diagnostics.first?.message.contains("Button actions") == true)
}
