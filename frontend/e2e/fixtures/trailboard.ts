// A complete SwiftPM app plus a local source library. Browser and runtime tests
// import these same files; no source rewriting or test-only runtime branches.
export function trailBoardProject(): Record<string, string> {
  const files: Record<string, string> = {
    "Package.swift": `// swift-tools-version: 6.0
import PackageDescription
let package = Package(name: "TrailBoard", platforms: [.iOS(.v17), .macOS(.v14)], dependencies: [
    .package(path: "Vendor/TrailKit")
], targets: [.executableTarget(name: "TrailBoard", dependencies: [.product(name: "TrailKit", package: "TrailKit")])])`,
    "Vendor/TrailKit/Package.swift": `// swift-tools-version: 6.0
import PackageDescription
let package = Package(name: "TrailKit", platforms: [.iOS(.v17), .macOS(.v14)], products: [
    .library(name: "TrailKit", targets: ["TrailKit"])
], targets: [.target(name: "TrailKit"), .testTarget(name: "TrailKitTests", dependencies: ["TrailKit"])])`,
    "Sources/TrailBoard/TrailBoardApp.swift": `import SwiftUI
@main
struct TrailBoardApp: App {
    var body: some Scene { WindowGroup { ContentView() } }
}`,
    "Sources/TrailBoard/ContentView.swift": `import SwiftUI
import TrailKit
struct ContentView: View {
    @State private var tab = 0
    @State private var supplies = 2
    @State private var distance = 5.0
    var body: some View {
        TabView(selection: $tab) {
            CatalogView().tabItem { Label("Explore", systemImage: "map") }.tag(0)
            PlannerView(supplies: $supplies, distance: $distance)
                .tabItem { Label("Planner", systemImage: "slider.horizontal.3") }.tag(1)
            SummaryView(supplies: supplies, distance: distance)
                .tabItem { Label("Summary", systemImage: "list.bullet") }.tag(2)
        }
    }
}`,
    "Sources/TrailBoard/CatalogView.swift": `import SwiftUI
import TrailKit
struct CatalogView: View {
    @State private var search = ""
    @State private var region = "All"
    var filteredRoutes: [String] {
        trailNames().filter { search.isEmpty || $0.localizedCaseInsensitiveContains(search) }
    }
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Text("TrailBoard").font(.largeTitle).bold()
                    Text("160 routes · local SwiftPM library").font(.caption)
                    TextField("Search routes", text: $search)
                    Picker("Region", selection: $region) {
                        Text("All").tag("All")
                        Text("Coast").tag("Coast")
                        Text("Hills").tag("Hills")
                    }
                    Text("Region: \\(region)")
                    LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], spacing: 12) {
                        ForEach(filteredRoutes, id: \\.self) { title in
                            NavigationLink(destination: RouteDetail(title: title)) { TrailTile(title: title) }
                        }
                    }
                }.padding()
            }.navigationTitle("Routes")
        }
    }
}`,
    "Sources/TrailBoard/RouteDetail.swift": `import SwiftUI
import TrailKit
struct RouteDetail: View {
    let title: String
    @State private var saved = false
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Text(title).font(.title).bold()
                Text("A route from the shared TrailKit library.")
                Toggle("Save route", isOn: $saved)
                Text(saved ? "Route saved" : "Ready to explore")
                ForEach(1...24, id: \\.self) { stop in Text("Stop \\(stop)").cardSurface() }
            }.padding()
        }.navigationTitle(title)
    }
}`,
    "Sources/TrailBoard/PlannerView.swift": `import SwiftUI
import TrailKit
struct PlannerView: View {
    @Binding var supplies: Int
    @Binding var distance: Double
    @State private var pace = "Relaxed"
    @State private var showingSummary = false
    var body: some View {
        NavigationStack {
            Form {
                Section("Your trip") {
                    Stepper("Supplies", value: $supplies, in: 0...12)
                    Text("Supplies: \\(supplies)")
                    Slider(value: $distance, in: 1...20, step: 1).accessibilityLabel("Distance")
                    Text("Distance: \\(Int(distance)) km")
                    ProgressView("Distance goal", value: distance, total: 20)
                    Picker("Pace", selection: $pace) {
                        Text("Relaxed").tag("Relaxed")
                        Text("Fast").tag("Fast")
                    }.pickerStyle(.segmented)
                    Text("Pace: \\(pace)")
                }
                Button("Trip summary") { showingSummary = true }
            }.navigationTitle("Planner")
        }.sheet(isPresented: $showingSummary) { TripSummary(supplies: supplies, distance: distance) }
    }
}`,
    "Sources/TrailBoard/SummaryView.swift": `import SwiftUI
import TrailKit
struct SummaryView: View {
    let supplies: Int
    let distance: Double
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Text("Your plan").font(.largeTitle).bold()
                Text("Supplies: \\(supplies)").cardSurface()
                Text("Distance: \\(Int(distance)) km").cardSurface()
                Text(tripRating(supplies: supplies)).emphasized()
            }.padding()
        }
    }
}`,
    "Sources/TrailBoard/TripSummary.swift": `import SwiftUI
struct TripSummary: View {
    @Environment(\\.dismiss) private var dismiss
    let supplies: Int
    let distance: Double
    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            Text("Trip summary").font(.title).bold()
            Text("Packed supplies: \\(supplies)")
            Text("Planned distance: \\(Int(distance)) km")
            Button("Done") { dismiss() }
        }.padding(24)
    }
}`,
    "Vendor/TrailKit/Sources/TrailKit/TrailTile.swift": `import SwiftUI
public struct TrailTile: View {
    let title: String
    public init(title: String) { self.title = title }
    public var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).font(.headline)
            Text("Walking guide").font(.caption).foregroundStyle(.secondary)
        }.cardSurface()
    }
}`,
    "Vendor/TrailKit/Sources/TrailKit/CardSurface.swift": `import SwiftUI
public extension View {
    func cardSurface() -> some View {
        self.padding(12).frame(maxWidth: .infinity, alignment: .leading).background(Color.white).cornerRadius(12)
    }
}`,
    "Vendor/TrailKit/Sources/TrailKit/Emphasized.swift": `import SwiftUI
public extension View {
    func emphasized() -> some View { self.font(.headline).foregroundStyle(.teal) }
}`,
    "Vendor/TrailKit/Sources/TrailKit/TripRating.swift": `public func tripRating(supplies: Int, minimum: Int = 3) -> String {
    return supplies >= minimum ? "Ready for the trail" : "Pack a little more"
}`,
    "Vendor/TrailKit/Tests/TrailKitTests/TrailKitTests.swift": `import XCTest
@testable import TrailKit
final class TrailKitTests: XCTestCase {
    func testRoutes() { XCTAssertEqual(trailNames().count, 160) }
}`,
  };
  const names = Array.from({ length: 160 }, (_, index) => `routeName${index + 1}`);
  files["Vendor/TrailKit/Sources/TrailKit/TrailNames.swift"] = `public func trailNames() -> [String] { [${names.map(name => name + "()").join(", ")}] }`;
  names.forEach((name, index) => {
    files[`Vendor/TrailKit/Sources/TrailKit/Routes/Route${index + 1}.swift`] =
      `func ${name}() -> String { "Route ${String(index + 1).padStart(3, "0")}" }`;
  });
  return files;
}
