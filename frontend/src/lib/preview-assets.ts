import type { ProjectFile } from "./projects";

type ImageEntry = { filename?: unknown; idiom?: unknown; scale?: unknown };

const imageTypes: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
};

export function previewAssets(files: readonly ProjectFile[]): ReadonlyMap<string, Blob> {
  const byPath = new Map(files.map(({ path, content }) => [path, content]));
  const assets = new Map<string, Blob>();
  for (const { path, content } of files) {
    const match = /(?:^|\/)[^/]+\.xcassets\/(?:[^/]+\/)*([^/]+)\.imageset\/Contents\.json$/.exec(path);
    if (!match || typeof content !== "string" || assets.has(match[1])) continue;
    const folder = path.slice(0, path.lastIndexOf("/") + 1);
    let images: unknown;
    try {
      images = (JSON.parse(content) as { images?: unknown } | null)?.images;
    } catch {
      continue;
    }
    if (!Array.isArray(images)) continue;
    const candidates = images.filter((item): item is ImageEntry =>
      item !== null && typeof item === "object" && !Array.isArray(item));
    const ranked = candidates.sort((a, b) => rank(a) - rank(b));
    for (const { filename } of ranked) {
      if (typeof filename !== "string" || !filename || /[/\\]/.test(filename)) continue;
      const type = imageTypes[filename.split(".").at(-1)?.toLowerCase() ?? ""];
      const data = byPath.get(folder + filename);
      if (typeof type !== "string" || !(data instanceof Blob)) continue;
      assets.set(match[1], data.type === type ? data : data.slice(0, data.size, type));
      break;
    }
  }
  return assets;
}

function rank(entry: ImageEntry) {
  const scale = entry.scale === "1x" ? 0 : entry.scale === "2x" ? 1 : 2;
  return (entry.idiom === "universal" ? 0 : 3) + scale;
}
