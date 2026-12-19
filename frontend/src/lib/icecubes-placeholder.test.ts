import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { SwiftWebRuntime, type WebView } from "./swift-web-runtime";

const source = readFileSync(new URL("../../e2e/fixtures/icecubes-placeholder/PlaceholderView.swift", import.meta.url), "utf8");
const nodes = (node: WebView): WebView[] => [node, ...node.children.flatMap(nodes)];

it("renders Ice Cubes' original parameterized PlaceholderView using its own #Preview", () => {
  const tree = nodes(new SwiftWebRuntime([source], "PlaceholderView").render());
  const placeholder = tree.find(node => node.name === "ContentUnavailableView")!;
  expect(placeholder.text).toBe("Nothing to see");
  expect(placeholder.symbol).toBe("square.and.arrow.up.trianglebadge.exclamationmark");
  expect(placeholder.children[0].text).toBe("This is a preview. Please try again.");
});

it("does not run unrelated preview blocks or replace a default app entry", () => {
  const runtime = new SwiftWebRuntime([`struct ContentView: View {
    var body: some View { Text("App") }
  }
  #Preview { unavailableNativeAPI() }`], "ContentView");
  expect(nodes(runtime.render()).some(node => node.text === "App")).toBe(true);
});
