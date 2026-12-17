// Manifests and XCTest targets are inputs for SwiftPM, not application views.
// Keep local Sources/Vendor libraries available to the browser interpreter.
export function swiftPreviewSources<T extends { path: string }>(files: T[]): T[] {
  return files.filter(file => !/(?:^|\/)Package(?:@swift-[\d.]+)?\.swift$/.test(file.path) &&
    !file.path.split("/").some(part => ["Tests", ".build", ".swiftpm"].includes(part)));
}
