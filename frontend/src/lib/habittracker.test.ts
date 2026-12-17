import { readFileSync } from "node:fs";
import { strFromU8, unzipSync } from "fflate";
import { expect, it } from "vitest";
import { SwiftWebRuntime, type WebView } from "./swift-web-runtime";

const files = unzipSync(readFileSync(new URL("../../e2e/fixtures/HabitTracker.zip", import.meta.url)));
const sources = Object.entries(files).filter(([name]) => name.endsWith(".swift")).map(([, data]) => strFromU8(data));
function nodes(node: WebView): WebView[] { return [node, ...node.children.flatMap(nodes)]; }

it("runs the unmodified HabitTracker project and restores Codable UserDefaults", () => {
  const data = new Map<string, string>();
  const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
  const runtime = new SwiftWebRuntime(sources, "ContentView", storage);
  let tree = nodes(runtime.render());
  function click(title: string) {
    const button = tree.find((node) => node.name === "Button" && nodes(node).some((item) => item.text === title));
    expect(button, title).toBeDefined();
    runtime.perform(button!.action!);
    tree = nodes(runtime.render());
  }
  function fill(title: string, value: string) {
    const field = tree.find((node) => node.name === "TextField" && node.text === title)!;
    runtime.perform(() => field.input!.update(value));
    tree = nodes(runtime.render());
  }
  click("New Habit");
  fill("Habit Name", "Read books");
  fill("Habit Description", "Read every day");
  click("Save");
  expect(tree.some((node) => node.text === "Read books")).toBe(true);
  expect(JSON.parse(data.get("Habits")!)[0].name).toBe("Read books");
  const link = tree.find((node) => node.name === "NavigationLink")!;
  runtime.perform(link.action!);
  tree = nodes(runtime.render());
  click("Increase Count");
  expect(JSON.parse(data.get("Habits")!)[0].count).toBe(1);
  expect(nodes(new SwiftWebRuntime(sources, "ContentView", storage).render()).some((node) => node.text === "Read books")).toBe(true);
  const restored = new SwiftWebRuntime(sources, "ContentView", storage);
  let restoredTree = nodes(restored.render());
  restored.perform(restoredTree.find((node) => node.name === "Button" && nodes(node).some((item) => item.text === "Edit"))!.action!);
  restoredTree = nodes(restored.render());
  restored.perform(restoredTree.find((node) => node.remove)!.remove!);
  expect(nodes(restored.render()).some((node) => node.text === "Read books")).toBe(false);
  expect(JSON.parse(data.get("Habits")!)).toEqual([]);
});
