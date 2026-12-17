import { describe, expect, it } from "vitest";
import { trailBoardProject } from "../../e2e/fixtures/trailboard";
import { swiftPreviewSources } from "./swift-preview-sources";
import { SwiftWebRuntime, type WebView } from "./swift-web-runtime";

function nodes(node: WebView): WebView[] { return [node, ...node.children.flatMap(nodes)]; }
const sources = () => swiftPreviewSources(Object.entries(trailBoardProject()).map(([path, source]) => ({ path, source })));

describe("large SwiftUI packages", () => {
  it("loads an unchanged 170+ file package with local library functions and multiple View extensions", () => {
    const files = sources();
    expect(files.length).toBeGreaterThan(170);
    expect(files.some(file => file.path.endsWith("Package.swift") || file.path.includes("/Tests/"))).toBe(false);
    const runtime = new SwiftWebRuntime(files.map(file => file.source), "ContentView");
    let tree = nodes(runtime.render());
    const find = (name: string) => tree.find(node => node.name === name)!;
    expect(tree.some(node => node.text === "Route 160")).toBe(true);
    expect(tree.filter(node => node.name === "NavigationLink")).toHaveLength(160);
    expect(tree.some(node => node.text === "Stop 24")).toBe(false);
    expect(find("LazyVGrid").settings.get("gridColumns")).toBe("minmax(0, 1fr) minmax(0, 1fr)");
    runtime.perform(() => find("TabView").input!.update(1));
    runtime.perform(() => find("Stepper").input!.update(4));
    runtime.perform(() => find("Slider").input!.update(14.4));
    tree = nodes(runtime.render());
    expect(find("Stepper").input!.value).toBe(4);
    expect(find("Slider").input!.value).toBe(14);
    expect(find("ProgressView").settings.get("progress")).toBe(.7);
    expect(tree.some(node => node.text === "Ready for the trail")).toBe(true);
    runtime.perform(() => find("Picker").input!.update("Coast"));
    runtime.perform(() => find("TabView").input!.update(0));
    tree = nodes(runtime.render());
    expect(find("Picker").input!.value).toBe("Coast");
    runtime.perform(() => find("TextField").input!.update("160"));
    tree = nodes(runtime.render());
    expect(tree.filter(node => node.name === "NavigationLink")).toHaveLength(1);
    expect(tree.some(node => node.text === "Route 160")).toBe(true);
    runtime.perform(tree.find(node => node.name === "NavigationLink")!.action!);
    tree = nodes(runtime.render());
    expect(tree.some(node => node.text === "Stop 24")).toBe(true);
    expect(() => runtime.perform(() => find("TabView").input!.update("wrong"))).toThrow("Invalid TabView selection");
  });

  it("clamps numeric controls without changing the step origin and short circuits Boolean expressions", () => {
    const runtime = new SwiftWebRuntime([`import SwiftUI
struct ContentView: View {
    @State var total = 1
    var body: some View { VStack {
        Stepper("Total", value: $total, in: 0...4, step: 2)
        Text(false && unavailable() ? "bad" : "short circuit")
        Text(true || false && unavailable() ? "precedence" : "bad")
        Text("Math: \\(-2 + 3 * 4)")
    } }
}`], "ContentView");
    let stepper = nodes(runtime.render()).find(node => node.name === "Stepper")!;
    expect(nodes(runtime.render()).some(node => node.text === "Math: 10")).toBe(true);
    expect(nodes(runtime.render()).some(node => node.text === "precedence")).toBe(true);
    runtime.perform(() => stepper.input!.update(3));
    expect(nodes(runtime.render()).find(node => node.name === "Stepper")!.input!.value).toBe(3);
    runtime.perform(() => stepper.input!.update(99));
    stepper = nodes(runtime.render()).find(node => node.name === "Stepper")!;
    expect(stepper.input!.value).toBe(4);
    runtime.perform(() => stepper.input!.update(-9));
    expect(nodes(runtime.render()).find(node => node.name === "Stepper")!.input!.value).toBe(0);
  });
});
