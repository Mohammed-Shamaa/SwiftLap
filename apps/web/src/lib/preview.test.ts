import { describe, expect, it } from "vitest";
import { parseResponse } from "./preview";

describe("preview contract", () => {
  it("accepts a bounded counter tree and diagnostics", () => {
    const root = { type: "VStack", spacing: 12, style: {}, children: [
      { type: "Text", parts: [{ state: "count" }], style: {} },
      { type: "Button", title: "+", increment: 1, style: {} },
    ] };
    expect(parseResponse({ version: 1, root, initialCount: 3, diagnostics: [] }).root).toEqual(root);
    expect(parseResponse({ version: 1, diagnostics: [{ message: "Unsupported", line: 2, column: 1 }] }).root)
      .toBeUndefined();
  });

  it.each([
    { type: "script", style: {} },
    { type: "Button", title: "Go", action: "arbitrary", style: {} },
    { type: "Text", parts: [], style: { background: "url(example)" } },
    { type: "HStack", spacing: -1, children: [], style: {} },
  ])("rejects invalid node %j", (root) => {
    expect(() => parseResponse({ version: 1, root, diagnostics: [] })).toThrow();
  });
});
