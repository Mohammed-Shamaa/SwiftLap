// swift-tools-version: 6.2
import PackageDescription

let package = Package(
    name: "SwiftLabParser",
    dependencies: [.package(url: "https://github.com/swiftlang/swift-syntax.git", exact: "602.0.0")],
    targets: [
        .executableTarget(name: "SwiftLabParser", dependencies: [
            .product(name: "SwiftSyntax", package: "swift-syntax"),
            .product(name: "SwiftParser", package: "swift-syntax"),
            .product(name: "SwiftParserDiagnostics", package: "swift-syntax"),
        ]),
        .testTarget(name: "SwiftLabParserTests", dependencies: ["SwiftLabParser"]),
    ]
)
