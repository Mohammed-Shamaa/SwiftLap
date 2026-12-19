import { strToU8, zip } from "fflate";
import { initialSource, swiftLabAppSource } from "./sample";
import { xcodeProject } from "./xcode-project";

export type ProjectFile = { path: string; content: string | Blob };
export type ProjectSummary = { id: string; name: string; entry: string | null; cloudRevision?: number; cloudPending?: boolean };
export type Project = ProjectSummary & { files: ProjectFile[] };

const maxFiles = 3_000;
const maxBytes = 100 * 1024 * 1024;
const editorFileLimit = 1024 * 1024;
const omittedFolders = new Set([".git", ".build", ".swiftpm", "DerivedData", "node_modules"]);

export function validPath(path: string) {
  return path.length <= 512 && path.split("/").every((part) =>
    part.length > 0 && part !== "." && part !== ".." && !/[\\:\u0000-\u001f]/.test(part));
}

export function filename(path: string) {
  return path.slice(path.lastIndexOf("/") + 1);
}

export function firstSwiftFile(files: ProjectFile[]) {
  const sources = files.filter((file) => file.path.endsWith(".swift") &&
    filename(file.path) !== "Package.swift" && !filename(file.path).endsWith("App.swift"));
  const primary = sources.filter(file => !file.path.split("/").some(part => /(?:Tests|Extension)$/.test(part)));
  const candidates = primary.length ? primary : sources;
  const isView = (file: ProjectFile) => typeof file.content === "string" && /\bstruct\s+\w+\s*:\s*(?:SwiftUI\.)?View\b/.test(file.content);
  return (candidates.find(file => filename(file.path) === "ContentView.swift" && isView(file)) ??
    candidates.find(file => filename(file.path) === "main.swift") ??
    candidates.find(file => /^(Root|Main)View\.swift$/.test(filename(file.path)) && isView(file)) ??
    candidates.find(isView) ?? candidates.find(file => filename(file.path) === "ContentView.swift") ?? candidates[0])?.path ?? null;
}

export function newProject(name: string, source = initialSource): Project {
  return {
    id: crypto.randomUUID(), name, entry: "App/ContentView.swift", files: [
      { path: "App/ContentView.swift", content: source },
      { path: "SwiftLab.xcodeproj/project.pbxproj", content: xcodeProject },
      { path: "App/SwiftLabApp.swift", content: swiftLabAppSource },
    ],
  };
}

async function importFile(file: File, path: string): Promise<ProjectFile> {
  const buffer = await file.arrayBuffer();
  if (file.size <= editorFileLimit) {
    try {
      const content = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(buffer);
      if (!content.includes("\0")) return { path, content };
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
    }
  }
  return { path, content: new Blob([buffer], { type: file.type }) };
}

export async function importFolder(selected: File[]): Promise<Project> {
  const projectName = selected[0]?.webkitRelativePath.split("/")[0];
  if (!projectName || !validPath(projectName)) throw new Error("Select a project folder to open.");
  const paths = new Set<string>();
  const entries: { file: File; path: string }[] = [];
  let bytes = 0;

  for (const file of selected) {
    const [root, ...parts] = file.webkitRelativePath.split("/");
    const path = parts.join("/");
    if (root !== projectName || !parts.length || !validPath(path)) {
      throw new Error("The folder contains an invalid file path.");
    }
    if (parts.some((part) => omittedFolders.has(part))) continue;
    if (paths.has(path)) throw new Error(`Duplicate project path: ${path}`);
    paths.add(path);
    entries.push({ file, path });
    bytes += file.size;
    if (entries.length > maxFiles || bytes > maxBytes) {
      throw new Error("Open Folder supports up to 3,000 files and 100 MiB per project.");
    }
  }

  if (entries.length === 0) throw new Error("This folder has no importable files.");
  const files: ProjectFile[] = [];
  for (let index = 0; index < entries.length; index += 32) {
    files.push(...await Promise.all(entries.slice(index, index + 32).map(({ file, path }) => importFile(file, path))));
  }
  files.sort((left, right) => left.path.localeCompare(right.path));
  return { id: crypto.randomUUID(), name: projectName, entry: firstSwiftFile(files), files };
}

export type FileTreeNode = { name: string; path: string } & (
  { type: "folder"; children: FileTreeNode[] } | { type: "file" }
);

export function fileTree(files: ProjectFile[]): FileTreeNode[] {
  const root: FileTreeNode[] = [];
  const folders = new Map<string, FileTreeNode[]>();
  folders.set("", root);
  for (const file of files) {
    let prefix = "";
    let siblings = root;
    const segments = file.path.split("/");
    for (const part of segments.slice(0, -1)) {
      prefix = prefix ? `${prefix}/${part}` : part;
      let children = folders.get(prefix);
      if (!children) {
        children = [];
        folders.set(prefix, children);
        siblings.push({ type: "folder", name: part, path: prefix, children });
      }
      siblings = children;
    }
    siblings.push({ type: "file", name: filename(file.path), path: file.path });
  }
  for (const siblings of folders.values()) {
    siblings.sort((left, right) => left.type === right.type ? left.name.localeCompare(right.name)
      : left.type === "folder" ? -1 : 1);
  }
  return root;
}

export function fileLanguage(path: string) {
  const extension = path.split(".").at(-1)?.toLowerCase();
  switch (extension) {
    case "swift": return "swift";
    case "json": case "xcstrings": return "json";
    case "md": return "markdown";
    case "plist": case "xml": case "storyboard": case "xib": return "xml";
    case "yml": case "yaml": return "yaml";
    case "sh": return "shell";
    default: return "plaintext";
  }
}

export async function exportProject(project: Project) {
  const contents: Record<string, Uint8Array> = Object.create(null);
  for (const file of project.files) {
    contents[file.path] = typeof file.content === "string"
      ? strToU8(file.content)
      : new Uint8Array(await file.content.arrayBuffer());
  }
  const data = await new Promise<Uint8Array>((resolve, reject) => {
    zip(contents, { level: 3 }, (error, bytes) => error ? reject(error) : resolve(bytes));
  });
  const blob = new Blob([new Uint8Array(data)], { type: "application/zip" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${project.name}.zip`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
