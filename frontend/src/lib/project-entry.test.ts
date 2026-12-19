import { expect, it } from "vitest";
import { firstSwiftFile } from "./projects";

it("chooses the app's SwiftUI root ahead of action extensions and test views", () => {
  expect(firstSwiftFile([
    { path: "ActionExtension/ActionRequestHandler.swift", content: "import UIKit\nclass ActionRequestHandler: NSObject {}" },
    { path: "AppTests/ContentView.swift", content: "struct ContentView: View { var body: some View { Text(\"Test\") } }" },
    { path: "App/RootView.swift", content: "import SwiftUI\nstruct RootView: View { var body: some View { Text(\"App\") } }" },
  ])).toBe("App/RootView.swift");
  expect(firstSwiftFile([{ path: "main.swift", content: "print(49)" }])).toBe("main.swift");
});
