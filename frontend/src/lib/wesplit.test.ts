import { readFileSync } from "node:fs";
import { strFromU8, unzipSync } from "fflate";
import { expect, it } from "vitest";
import { SwiftWebRuntime, type WebView } from "./swift-web-runtime";

const archive = unzipSync(readFileSync(new URL("../../e2e/fixtures/WeSplit.zip", import.meta.url)));
const sources = Object.entries(archive).filter(([path]) => path.endsWith(".swift")).map(([, bytes]) => strFromU8(bytes));
const nodes = (node: WebView): WebView[] => [node, ...node.children.flatMap(nodes)];

it("runs Mariaelena Silveira's original MIT WeSplit sources without rewriting them", () => {
  const runtime = new SwiftWebRuntime(sources, "ContentView");
  let tree = nodes(runtime.render());
  const amount = tree.find(node => node.name === "TextField")!;
  expect(tree.find(node => node.name === "Picker")!.options![0]).toEqual({ title: "2 people", value: 2 });
  runtime.perform(() => amount.input!.update("100"));
  tree = nodes(runtime.render());
  expect(tree.some(node => node.text === "$120.00")).toBe(true);
  expect(tree.some(node => node.text === "$30.00")).toBe(true);
  runtime.perform(() => tree.find(node => node.name === "Picker" && node.text === "tip")!.input!.update(15));
  tree = nodes(runtime.render());
  expect(tree.some(node => node.text === "$115.00")).toBe(true);
  expect(tree.some(node => node.text === "$28.75")).toBe(true);
  runtime.perform(() => tree.find(node => node.name === "TextField")!.focus!.update(true));
  tree = nodes(runtime.render());
  const done = tree.find(node => node.name === "Button" && node.children.some(child => child.text === "Done"))!;
  expect(done).toBeDefined();
  runtime.perform(done.action!);
  expect(nodes(runtime.render()).find(node => node.name === "TextField")!.focus!.value).toBe(false);
});
