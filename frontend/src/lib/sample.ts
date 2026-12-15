export const initialSource = "import SwiftUI\n\nstruct ContentView: View {\n    @State private var count = 0\n\n    var body: some View {\n        VStack(spacing: 18) {\n            Text(\"Counter\")\n                .font(.largeTitle)\n\n            Text(\"\\(count)\")\n                .font(.title)\n                .foregroundColor(.indigo)\n\n            HStack(spacing: 12) {\n                Button(\"−\") { count -= 1 }\n                Button(\"+\") { count += 1 }\n            }\n        }\n        .padding(24)\n    }\n}\n";
export const swiftLabAppSource = `import SwiftUI

@main
struct SwiftLabApp: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
        }
    }
}
`;
