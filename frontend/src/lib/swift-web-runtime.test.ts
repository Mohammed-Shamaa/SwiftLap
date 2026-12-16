import { describe, expect, it } from "vitest";
import { SwiftWebRuntime, type WebView } from "./swift-web-runtime";

function descendants(node: WebView): WebView[] {
  return [node, ...node.children.flatMap(descendants)];
}

describe("browser Swift preview", () => {
  it("runs a pure Swift algorithm in console mode with print and ranges", () => {
    const runtime = new SwiftWebRuntime([], "Console");
    const output = runtime.runConsole([`
      func fibonacci(_ n: Int) -> Int {
        if n <= 1 { return n }
        return fibonacci(n - 1) + fibonacci(n - 2)
      }
      for number in 0...8 {
        print("fib(\\(number)) = \\(fibonacci(number))")
      }
      let values = [1, 2, 3]
      print("sum = \\(values.reduce(0) { $0 + $1 })")
    `], "main.swift");
    expect(output).toEqual([
      "fib(0) = 0", "fib(1) = 1", "fib(2) = 1", "fib(3) = 2", "fib(4) = 3",
      "fib(5) = 5", "fib(6) = 8", "fib(7) = 13", "fib(8) = 21", "sum = 6",
    ]);
  });

  it("shares the same observable object between the entry view and a child", () => {
    const source = `
      final class Tally: ObservableObject {
        @Published private(set) var total = 0
        func add(_ amount: Int) { total += amount }
      }
      struct ContentView: View {
        @StateObject private var tally = Tally()
        var body: some View {
          VStack {
            ResultView(tally: tally)
            Button("Add") { tally.add(4) }
          }
        }
      }
      struct ResultView: View {
        @ObservedObject var tally: Tally
        var body: some View { Text("Total: \\(tally.total)") }
      }
    `;
    const runtime = new SwiftWebRuntime([source], "ContentView");
    const initial = descendants(runtime.render());
    expect(initial.some((node) => node.text === "Total: 0")).toBe(true);
    runtime.perform(initial.find((node) => node.name === "Button")!.action!);
    expect(descendants(runtime.render()).some((node) => node.text === "Total: 4")).toBe(true);
    expect(descendants(new SwiftWebRuntime([source], "ContentView").render()).some((node) =>
      node.text === "Total: 0")).toBe(true);
  });

  it("never looks up browser capabilities by name", () => {
    const runtime = new SwiftWebRuntime([`
      struct ContentView: View {
        var body: some View { Button("Go") { fetch("https://example.invalid") } }
      }
    `], "ContentView");
    const action = descendants(runtime.render()).find((node) => node.name === "Button")!.action!;
    expect(() => runtime.perform(action)).toThrow("Unsupported Swift identifier 'fetch'");
  });
});
