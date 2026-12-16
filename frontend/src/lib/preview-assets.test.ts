import { describe, expect, it } from "vitest";
import { previewAssets } from "./preview-assets";

describe("asset catalog preview", () => {
  it("selects the universal image declared in the catalog", () => {
    const directory = "Resources/Assets.xcassets/Drinks/cafe-coffee.imageset/";
    const photo = new Blob(["image"], { type: "image/png" });
    const assets = previewAssets([
      { path: directory + "Contents.json", content: JSON.stringify({ images: [
        { filename: "phone.jpg", idiom: "iphone" },
        { filename: "coffee.png", idiom: "universal", scale: "1x" },
      ] }) },
      { path: directory + "phone.jpg", content: new Blob(["phone"]) },
      { path: directory + "coffee.png", content: photo },
    ]);
    expect(assets.get("cafe-coffee")).toBe(photo);
  });

  it("skips malformed entries and refuses paths that leave the image set", () => {
    const assets = previewAssets([
      { path: "Assets.xcassets/example.imageset/Contents.json", content: JSON.stringify({
        images: [null, "invalid", { filename: "../outside.png", idiom: "universal" }, { filename: "art.svg" }],
      }) },
      { path: "Assets.xcassets/example.imageset/../outside.png", content: new Blob(["outside"]) },
      { path: "Assets.xcassets/example.imageset/art.svg", content: new Blob(["svg"]) },
    ]);
    expect(assets.size).toBe(0);
  });
});
