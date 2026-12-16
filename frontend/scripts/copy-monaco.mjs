import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";

const source = new URL("../node_modules/monaco-editor/", import.meta.url);
const { version } = JSON.parse(await readFile(new URL("package.json", source), "utf8"));
const target = new URL(`../public/monaco/${version}/`, import.meta.url);
const scripts = new URL("vs/", target);
await mkdir(target, { recursive: true });
await Promise.all([
  cp(new URL("min/vs/", source), scripts, { recursive: true }),
  cp(new URL("LICENSE", source), new URL("LICENSE", target)),
  cp(new URL("ThirdPartyNotices.txt", source), new URL("ThirdPartyNotices.txt", target)),
]);

// Monaco's AMD modules declare shared helper names in script scope.
// Keep those helpers local to each module when the loader fetches them in parallel.
for (const file of await readdir(scripts, { recursive: true })) {
  if (!file.endsWith(".js")) continue;
  const path = new URL(file.replaceAll("\\", "/"), scripts);
  const script = await readFile(path, "utf8");
  if (/^(?:var|let|const) /.test(script) && /\bdefine\("vs\//.test(script)) {
    await writeFile(path, `(function () {\n${script}\n}).call(globalThis);\n`);
  }
}
