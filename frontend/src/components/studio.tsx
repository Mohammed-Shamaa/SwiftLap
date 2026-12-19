"use client";

import { swiftPreviewSources } from "@/lib/swift-preview-sources";

import { strFromU8 } from "fflate";
import Editor, { loader, type OnMount } from "@monaco-editor/react";
import { BatteryFull, Braces, ChevronDown, CircleAlert, CodeXml, Download, FilePlus2, FolderOpen, List, Play, Plus, Radio, Signal, Smartphone, Sparkles, Wifi, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import type { editor } from "monaco-editor";
import { dependencies } from "../../package.json";
import { MAX_PROJECT_PREVIEW_BYTES, MAX_PROJECT_PREVIEW_FILES, parseResponse, type Diagnostic, type Preview } from "@/lib/preview";
import { exportProject, fileLanguage, filename, fileTree, validPath, type Project, type ProjectSummary } from "@/lib/projects";
import { ProjectFileTree } from "./file-tree";
import { PhoneContent } from "./phone";
import { AiChat } from "./ai-chat";
import { InteractivePhone } from "./interactive-phone";
import type { SwiftWebRuntime, WebView } from "@/lib/swift-web-runtime";
import type { DraftEdit, Saved } from "./projects";

loader.config({ paths: { vs: `/monaco/${dependencies["monaco-editor"]}/vs` } });

type RunState = "ready" | "running" | "success" | "error";

function PhoneFrame({ compact, live, children }: { compact: boolean; live: boolean; children: ReactNode }) {
  const fullWidth = 460;
  const fullHeight = 976;
  const canvas = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(0.6);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const resize = () => {
      const style = window.getComputedStyle(element);
      const availableWidth = element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const availableHeight = Math.max(310, window.innerHeight - 152);
      setFit(Math.min(1, Math.max(1, availableWidth) / fullWidth, availableHeight / fullHeight));
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    window.addEventListener("resize", resize);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", resize);
    };
  }, []);

  return <div className="preview-canvas" ref={canvas}>
    <div className="phone" style={{ width: fullWidth, height: fullHeight, zoom: fit * (compact ? 0.78 : 1) }}>
      <div className="phone-screen">
        <div className="device-bar" aria-hidden="true">
          <span>9:41</span><i /><span><Signal size={16} /><Wifi size={16} /><BatteryFull size={21} /></span>
        </div>
        <div className={live ? "phone-content phone-content-live" : "phone-content"}>{children}</div>
        <div className="home-indicator" aria-hidden="true"><span /></div>
      </div>
    </div>
  </div>;
}

function WorkspaceDivider({ label, panelId, side, resize, reset }: {
  label: string;
  panelId: string;
  side: "left" | "right";
  resize: (width: number) => void;
  reset: () => void;
}) {
  const drag = useRef({ x: 0, width: 0 });
  const direction = side === "left" ? 1 : -1;
  const panelWidth = (element: HTMLElement) => (
    side === "left" ? element.previousElementSibling : element.nextElementSibling
  )?.getBoundingClientRect().width ?? 0;

  return <div className="workspace-divider" role="separator" tabIndex={0} aria-label={label}
    aria-orientation="vertical" aria-controls={panelId}
    onPointerDown={(event) => {
      if (event.button !== 0) return;
      const handle = event.currentTarget;
      drag.current = { x: event.clientX, width: panelWidth(handle) };
      handle.focus();
      handle.setPointerCapture(event.pointerId);
    }}
    onPointerMove={(event) => {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
      resize(drag.current.width + direction * (event.clientX - drag.current.x));
    }}
    onKeyDown={(event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      resize(panelWidth(event.currentTarget) + direction * (event.key === "ArrowRight" ? 32 : -32));
    }}
    onDoubleClick={reset}
  />;
}

export default function ProjectStudio({ project, projects, busy, saved, workspaceError, update, commitEdits, accountControls, onProjects, open, create, importProject }: {
  project: Project;
  projects: ProjectSummary[];
  busy: boolean;
  saved: Saved;
  workspaceError: string;
  update: (change: (current: Project) => Project, edit?: DraftEdit) => void;
  commitEdits: () => Promise<boolean> | undefined;
  accountControls?: ReactNode;
  onProjects: () => void;
  open: (id: string) => void;
  create: (name: string) => void;
  importProject: (files: File[]) => void;
}) {
  const firstPath = project.entry ?? project.files[0]?.path;
  const [activePath, setActivePath] = useState(firstPath);
  const [tabs, setTabs] = useState<string[]>(firstPath ? [firstPath] : []);
  const [form, setForm] = useState<"project" | "file" | "rename" | "delete">();
  const [formInput, setFormInput] = useState("");
  const [formError, setFormError] = useState("");
  const [result, setResult] = useState<Preview>();
  const [interactive, setInteractive] = useState<{ runtime: SwiftWebRuntime; initial: WebView }>();
  const [filePreview, setFilePreview] = useState(false);
  const [issues, setIssues] = useState<Diagnostic[]>([]);
  const [checkedSources, setCheckedSources] = useState(() => new Map<string, string>());
  const [issuePath, setIssuePath] = useState<string>();
  const [state, setState] = useState<RunState>("ready");
  const [revision, setRevision] = useState(0);
  const [compact, setCompact] = useState(false);
  const [explorerWidth, setExplorerWidth] = useState<number>();
  const [previewWidth, setPreviewWidth] = useState(38);
  const workspaceRef = useRef<HTMLElement>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const [bottomTab, setBottomTab] = useState<"problems" | "console">("problems");
  const [consoleLines, setConsoleLines] = useState<string[]>([]);
  const [aiOpen, setAiOpen] = useState(false);
  const [showAiTip, setShowAiTip] = useState(false);
  const [consoleMode, setConsoleMode] = useState(false);
  const swiftProduct = useRef("");
  const instance = useRef<editor.IStandaloneCodeEditor>(null);
  const monaco = useRef<Parameters<OnMount>[1]>(null);
  const request = useRef<AbortController>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const editorIssues = useRef<Diagnostic[]>([]);
  const jump = useRef<Diagnostic | undefined>(undefined);
  const selected = project.files.find((file) => file.path === activePath);
  const entry = project.files.find((file) => file.path === project.entry);
  const latestProject = useRef(project);
  const initialProject = useRef(project);
  const tree = useMemo(() => fileTree(project.files), [project.files]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        setShowAiTip(localStorage.getItem("swiftlab-ai-tip-seen") !== "1");
      } catch {
        setShowAiTip(true);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  function dismissAiTip() {
    setShowAiTip(false);
    try {
      localStorage.setItem("swiftlab-ai-tip-seen", "1");
    } catch {
      // The tip can still be dismissed while the editor is open.
    }
  }

  function resizePreview(width: number) {
    const total = workspaceRef.current?.clientWidth;
    if (total) setPreviewWidth(100 * width / total);
  }

  const run = useCallback(async (workspace: Project, operation?: "test", fileOnly = false) => {
    if (!workspace.entry) return;
    const files = workspace.files.flatMap((file) => file.path.endsWith(".swift") && typeof file.content === "string" && (!fileOnly || file.path === workspace.entry)
      ? [{ path: file.path, source: file.content }] : []);
    request.current?.abort();
    const controller = new AbortController();
    let interactiveFailure: Diagnostic | undefined;
    request.current = controller;
    setState("running");
    setFilePreview(fileOnly);
    setIssues([]);
    setConsoleLines([]);
    setIssuePath(workspace.entry);
    try {
      await commitEdits();
      if (controller.signal.aborted) return;
      const source = files.find(({ path }) => path === workspace.entry)?.source ?? "";
      const usesSwiftUI = files.some(({ source: fileSource }) =>
        /:\s*(?:SwiftUI\.)?View\b|\b(?:@StateObject|@ObservedObject|@EnvironmentObject)\b/.test(fileSource));
      if (!usesSwiftUI || operation === "test") {
        try {
          let payload = JSON.stringify({ files });
          if (files.some(({ path }) => path === "Package.swift")) {
            const total = workspace.files.reduce((size, file) => size + (typeof file.content === "string"
              ? file.content.length : Math.ceil(file.content.size / 3) * 4), 0);
            if (workspace.files.length > 128 || total > 512 * 1024) throw new Error("Swift packages support up to 128 files and 512 KiB per run.");
            const packageFiles = await Promise.all(workspace.files.map(async ({ path, content }) =>
              typeof content === "string" ? { path, source: content }
                : { path, source: btoa(strFromU8(new Uint8Array(await content.arrayBuffer()), true)), encoding: "base64" }));
            const product = operation ? undefined : swiftProduct.current.trim() || undefined;
            payload = JSON.stringify({ files: packageFiles, product, operation });
          }
          const response = await fetch("/api/swift-run", {
            method: "POST", headers: { "content-type": "application/json" },
            body: payload, signal: controller.signal,
          });
          const execution = await response.json();
          if (!response.ok) throw new Error(execution.message ?? "Linux Swift runner is unavailable.");
          let lines: string[];
          if (execution.configured === false) {
            if (files.some(({ path }) => path === "Package.swift")) throw new Error("Swift packages require the official Linux compiler.");
            const { SwiftWebRuntime } = await import("@/lib/swift-web-runtime");
            lines = new SwiftWebRuntime([], "Console").runConsole(files.map((file) => file.source), workspace.entry);
          } else {
            lines = [execution.output];
          }
          if (controller.signal.aborted) return;
          setConsoleLines(lines.some(Boolean) ? lines : ["Program completed with no output."]);
          setConsoleMode(true);
          setInteractive(undefined);
          setResult(undefined);
          setIssues([]);
          setBottomTab("console");
          setPanelOpen(true);
          if (execution.exitCode) setIssues([{ message: "Swift failed. See Console for compiler or runtime output.", line: 1, column: 1 }]);
          setState(execution.exitCode ? "error" : "success");
          return;
        } catch (error) {
          if (controller.signal.aborted) return;
          const message = error instanceof Error ? error.message : "This Swift program could not be interpreted.";
          setConsoleMode(true);
          setInteractive(undefined);
          setResult(undefined);
          setIssues([{ message, line: 1, column: 1 }]);
          setBottomTab("problems");
          setState("error");
          setPanelOpen(true);
          return;
        }
      }
      setConsoleMode(false);
      const previewFiles = swiftPreviewSources(files);
      const entryType = /\bstruct\s+(\w+)\s*:\s*(?:SwiftUI\.)?View\b/.exec(source)?.[1];
      if (entryType && previewFiles.some(({ source }) => /@StateObject\b|@ObservedObject\b|\b(?:ContentUnavailableView|NavigationStack|NavigationLink|ScrollView|ForEach|LazyVStack|LazyHStack|LazyVGrid|TabView|Picker|Slider|Stepper|ProgressView|List|Section|Group|Form|Toggle|TextField|SecureField)\s*[{(]/.test(source))) {
        try {
          const { SwiftWebRuntime } = await import("@/lib/swift-web-runtime");
          if (controller.signal.aborted) return;
          const runtime = new SwiftWebRuntime(previewFiles.map((file) => file.source), entryType, {
            getItem: (key) => localStorage.getItem(`swiftlab-app:${workspace.id}:${key}`),
            setItem: (key, value) => localStorage.setItem(`swiftlab-app:${workspace.id}:${key}`, value),
          });
          const initial = runtime.render();
          setInteractive({ runtime, initial });
          setResult(undefined);
          setRevision((value) => value + 1);
          setState("success");
          return;
        } catch (error) {
          if (controller.signal.aborted) return;
          const message = error instanceof Error ? error.message : "This SwiftUI project could not be interpreted.";
          interactiveFailure = { message, line: 1, column: 1 };
          setInteractive(undefined);
          setResult(undefined);
          setIssues([{ message, line: 1, column: 1 }]);
          // Give the server translator a chance to handle views outside the interactive subset.
        }
      }
      setInteractive(undefined);
      const payload = JSON.stringify({ entry: workspace.entry, files });
      if (files.length > MAX_PROJECT_PREVIEW_FILES || new TextEncoder().encode(payload).byteLength > MAX_PROJECT_PREVIEW_BYTES) {
        setIssues([interactiveFailure ?? { message: "This project exceeds the server preview limit (256 Swift files / 512 KiB). Importing files does not mean all targets can execute: native Apple frameworks and arbitrary SwiftUI packages are not supported by the browser runtime. You can still edit and export this project.", line: 1, column: 1 }]);
        setResult(undefined);
        setState("error");
        setPanelOpen(true);
        return;
      }
      const response = await fetch("/api/preview", {
        method: "POST", headers: { "content-type": "application/json" }, body: payload, signal: controller.signal,
      });
      const parsed = parseResponse(await response.json());
      if (controller.signal.aborted) return;
      setCheckedSources(new Map(files.map(({ path, source }) => [path, source])));
      setIssues(!parsed.root && interactiveFailure ? [interactiveFailure] : parsed.diagnostics);
      if (parsed.root) {
        setResult(parsed);
        setRevision((value) => value + 1);
        setState("success");
      } else {
        setResult(undefined);
        setState("error");
        setPanelOpen(true);
      }
    } catch {
      if (controller.signal.aborted) return;
      setIssues([interactiveFailure ?? { message: "Could not load the preview. Try running again.", line: 1, column: 1 }]);
      setResult(undefined);
      setState("error");
      setPanelOpen(true);
    }
  }, [commitEdits]);

  function applySuggestion(issue: Diagnostic, suggestion: NonNullable<Diagnostic["suggestions"]>[number]) {
    const path = issue.path ?? issuePath;
    const current = latestProject.current;
    const source = current.files.find((file) => file.path === path)?.content;
    if (!path || typeof source !== "string" || source !== checkedSources.get(path)) return;
    let remaining = source.length;
    let content = source;
    for (const { start, end, replacement } of [...suggestion.edits].sort((a, b) => b.start - a.start || b.end - a.end)) {
      if (start > end || end > remaining) return;
      content = content.slice(0, start) + replacement + content.slice(end);
      remaining = start;
    }
    const edit = { path, content };
    const change = (workspace: Project) => ({
      ...workspace,
      files: workspace.files.map((file) => file.path === path ? { ...file, content } : file),
    });
    update(change, edit);
    void run(change(current));
  }

  useEffect(() => {
    const startup = window.setTimeout(() => {
      void run(initialProject.current);
    }, 0);
    return () => {
      window.clearTimeout(startup);
      request.current?.abort();
    };
  }, [run]);

  useEffect(() => { latestProject.current = project; }, [project]);

  const markIssues = useCallback((diagnostics: Diagnostic[]) => {
    const model = instance.current?.getModel();
    if (!model || !monaco.current) return;
    const severity = monaco.current.MarkerSeverity.Error;
    monaco.current.editor.setModelMarkers(model, "swiftlab", diagnostics.map((issue) => {
      const line = Math.min(issue.line, model.getLineCount());
      const column = Math.min(issue.column, model.getLineMaxColumn(line));
      return {
        message: issue.message, severity,
        startLineNumber: line, endLineNumber: line,
        startColumn: column, endColumn: Math.min(column + 1, model.getLineMaxColumn(line)),
      };
    }));
  }, []);

  const placeCursor = useCallback((issue: Diagnostic) => {
    const editorInstance = instance.current;
    const model = editorInstance?.getModel();
    if (!editorInstance || !model || model.isDisposed()) return;
    const line = Math.min(issue.line, model.getLineCount());
    const column = Math.min(issue.column, model.getLineMaxColumn(line));
    editorInstance.revealLineInCenter(line);
    editorInstance.setPosition({ lineNumber: line, column });
    editorInstance.focus();
  }, []);

  useEffect(() => {
    editorIssues.current = issues.filter((issue) => (issue.path ?? issuePath) === activePath);
    markIssues(editorIssues.current);
    if (jump.current) {
      const issue = jump.current;
      jump.current = undefined;
      const frame = requestAnimationFrame(() => placeCursor(issue));
      return () => cancelAnimationFrame(frame);
    }
  }, [activePath, issuePath, issues, markIssues, placeCursor]);

  const onMount: OnMount = (editorInstance, api) => {
    instance.current = editorInstance;
    monaco.current = api;
    markIssues(editorIssues.current);
    if (jump.current) {
      placeCursor(jump.current);
      jump.current = undefined;
    }
    editorInstance.addCommand(api.KeyMod.CtrlCmd | api.KeyCode.Enter, () => {
      void run(latestProject.current);
    });
  };

  function changeSource(next: string | undefined) {
    if (!selected || typeof selected.content !== "string") return;
    const code = next ?? "";
    if (selected.content === code) return;
    update((current) => ({
      ...current,
      files: current.files.map((file) => file.path === selected.path ? { ...file, content: code } : file),
    }), { path: selected.path, content: code });
    if (selected.path.endsWith(".swift")) resetPreview();
  }

  function resetPreview() {
    request.current?.abort();
    setState("ready");
    setIssues([]);
    setIssuePath(undefined);
    setResult(undefined);
    setInteractive(undefined);
    setConsoleLines([]);
    setConsoleMode(false);
  }

  function openFile(path: string) {
    setTabs((current) => current.includes(path) ? current : [...current, path]);
    setActivePath(path);
  }

  function closeTab(path: string) {
    const remaining = tabs.filter((tab) => tab !== path);
    setTabs(remaining);
    if (activePath === path) setActivePath(remaining[Math.min(tabs.indexOf(path), remaining.length - 1)]);
  }

  function showForm(mode: NonNullable<typeof form>, value = "") {
    setForm(mode);
    setFormInput(value);
    setFormError("");
  }

  function confirmForm(event: FormEvent) {
    event.preventDefault();
    const path = formInput.trim();
    if (form === "project") {
      if (!path || path.length > 80 || path.includes("/") || !validPath(path)) {
        setFormError("Enter a project name of 1–80 characters.");
        return;
      }
      setForm(undefined);
      create(path);
      return;
    }

    if (form === "delete" && selected) {
      closeTab(selected.path);
      if (selected.path.endsWith(".swift")) resetPreview();
      update((current) => ({
        ...current,
        files: current.files.filter((file) => file.path !== selected.path),
        entry: current.entry === selected.path ? null : current.entry,
      }));
    } else if (form === "file" || (form === "rename" && selected)) {
      const oldPath = form === "rename" ? selected?.path : undefined;
      const conflict = project.files.some((file) => file.path !== oldPath &&
        (file.path === path || file.path.startsWith(path + "/") || path.startsWith(file.path + "/")));
      if (!validPath(path) || conflict) {
        setFormError("Enter a valid, unused file path, such as Views/Detail.swift.");
        return;
      }
      update((current) => ({
        ...current,
        files: oldPath
          ? current.files.map((file) => file.path === oldPath ? { ...file, path } : file)
          : [...current.files, { path, content: "" }],
        entry: (oldPath && current.entry === oldPath) || (!oldPath && !current.entry)
          ? path.endsWith(".swift") ? path : null : current.entry,
      }));
      if (oldPath) {
        setTabs((current) => current.map((tab) => tab === oldPath ? path : tab));
        setActivePath(path);
        if (oldPath.endsWith(".swift") || path.endsWith(".swift")) resetPreview();
      } else {
        openFile(path);
        if (path.endsWith(".swift")) resetPreview();
      }
    }
    setForm(undefined);
  }

  function goToIssue(issue: Diagnostic) {
    const path = issue.path ?? issuePath;
    if (!path) return;
    if (path === activePath) placeCursor(issue);
    else {
      jump.current = issue;
      openFile(path);
    }
  }

  const status = { ready: "Ready to run", running: "Running…", success: "Preview up to date", error: "Preview failed" }[state];

  return (
    <div className="studio">
      <header className="topbar">
        <div className="brand"><div className="brand-icon"><CodeXml size={21} /></div><strong>SwiftLab</strong><span>Studio</span></div>
        <div className="top-actions">
          <button type="button" className="projects-home" onClick={onProjects}><List size={15} /> Projects</button>
          {accountControls}
          <div className="ai-launch">
            <button type="button" className="ai-launch-button" aria-expanded={aiOpen} onClick={() => {
              dismissAiTip();
              setAiOpen((open) => !open);
            }}>
              <Sparkles size={16} aria-hidden="true" /> AI Chat
            </button>
            {showAiTip && !aiOpen && <div className="ai-launch-tip">
              <div><strong>Need a hand in this project?</strong><p>Ask about your code or share a screenshot.</p></div>
              <button type="button" aria-label="Dismiss AI Chat tip" onClick={dismissAiTip}><X size={15} /></button>
            </div>}
          </div>
          {project.files.some(({ path }) => path === "Package.swift") &&
            <input className="swift-product" aria-label="SwiftPM executable product" placeholder="Default executable"
              title="SwiftPM executable product. Leave blank to use the default." maxLength={80}
              onChange={(event) => { swiftProduct.current = event.currentTarget.value; }} />}
          <span className="saved" title={saved === "Saved locally" ? "Stored in this browser on this device." : undefined}><Radio size={13} />{saved}</span>
          <button className="run" type="button"
            onClick={() => void run(project)}
            disabled={busy || state === "running" || typeof entry?.content !== "string"}
            title="Run preview (Ctrl or Cmd + Enter)"><Play size={14} fill="currentColor" /> Run</button>
        </div>
      </header>
      <main ref={workspaceRef} className={consoleMode ? "workspace console-mode" : "workspace"} style={{
        "--explorer-requested-width": explorerWidth === undefined ? undefined : `${explorerWidth}px`,
        "--preview-width": `${previewWidth}%`,
      } as CSSProperties}>
        <aside id="file-explorer" className="explorer" aria-label="File explorer">
          <h2>Explorer</h2>
          <div className="project-actions">
            {project.files.some(({ path }) => path === "Package.swift") &&
              <button type="button" disabled={busy || state === "running" || !project.entry}
                onClick={() => void run(project, "test")}>Test Package</button>}
            <button type="button" disabled={busy} onClick={() => showForm("project")}><Plus size={14} /> New Project</button>
            <button type="button" disabled={busy} onClick={() => folderInput.current?.click()}><FolderOpen size={14} /> Open Folder</button>
            <input hidden multiple type="file" aria-label="Project folder" ref={(element) => {
              element?.setAttribute("webkitdirectory", "");
              folderInput.current = element;
            }} onChange={(event) => {
              const files = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = "";
              if (files.length) importProject(files);
            }} />
            <select aria-label="Open saved project" disabled={busy} value={project.id} onChange={(event) => open(event.target.value)}>
              {projects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </div>
          <div className="project-tools">
            <span title={project.name}>{project.name}</span>
            <button type="button" aria-label="New file" title="New file" disabled={busy} onClick={() => showForm("file")}><FilePlus2 size={16} /></button>
            <button type="button" aria-label="Download project ZIP" title="Download project ZIP" disabled={busy}
              onClick={() => void exportProject(project).catch(() => setFormError("The project could not be exported."))}><Download size={16} /></button>
          </div>
          {workspaceError && <p className="project-error" role="alert">{workspaceError}</p>}
          {!form && formError && <p className="project-error" role="alert">{formError}</p>}
          {form && <form className="project-form" onSubmit={confirmForm}>
            {form === "delete" ? <p>Delete {filename(selected?.path ?? "")}?</p> : <label>
              {form === "project" ? "Project name" : "File path"}
              <input autoFocus value={formInput} onChange={(event) => setFormInput(event.target.value)} />
            </label>}
            {formError && <p className="project-error" role="alert">{formError}</p>}
            <div>
              <button type="submit" disabled={busy}>{form === "delete" ? "Delete" : "Save"}</button>
              <button type="button" onClick={() => { setForm(undefined); setFormError(""); }}>Cancel</button>
            </div>
          </form>}
          <div className="tree-scroll"><ProjectFileTree nodes={tree} active={activePath} entry={project.entry} select={openFile} /></div>
        </aside>
        <WorkspaceDivider label="Resize file explorer" panelId="file-explorer" side="left"
          resize={setExplorerWidth} reset={() => setExplorerWidth(undefined)} />
        <section className="editor-pane" aria-label="Swift code editor">
          <div className="tabs">{tabs.map((path) =>
            <div key={path} className={path === activePath ? "tab active-tab" : "tab"} title={path}>
              <button type="button" onClick={() => openFile(path)} aria-pressed={path === activePath}>
                <Braces size={15} /> {filename(path)}
              </button>
              <button className="close-tab" type="button" aria-label={"Close " + filename(path)} onClick={() => closeTab(path)}><X size={13} /></button>
            </div>)}</div>
          {selected && <div className="file-toolbar">
            <span title={selected.path}>{selected.path}</span>
            {selected.path.endsWith(".swift") && typeof selected.content === "string" && /\bstruct\s+\w+\s*:\s*(?:SwiftUI\.)?View\b/.test(selected.content) &&
              <button type="button" onClick={() => {
                const next = { ...project, entry: selected.path };
                update(current => ({ ...current, entry: selected.path }));
                void run(next, undefined, true);
              }}>Preview file only</button>}
            {selected.path.endsWith(".swift") && selected.path !== project.entry && typeof selected.content === "string" &&
              <button type="button" onClick={() => { update((current) => ({ ...current, entry: selected.path })); resetPreview(); }}>Use for Preview</button>}
            <button type="button" onClick={() => showForm("rename", selected.path)}>Rename</button>
            <button type="button" onClick={() => showForm("delete")}>Delete</button>
          </div>}
          <div className="editor-surface">
            {selected && typeof selected.content === "string" ? <Editor
              height="100%" path={"/" + project.id + "/" + selected.path.split("/").map(encodeURIComponent).join("/")}
              language={fileLanguage(selected.path)} value={selected.content} onMount={onMount} onChange={changeSource}
              theme="vs-dark" loading={<span className="editor-loading">Loading editor…</span>}
              options={{ automaticLayout: true, editContext: false, minimap: { enabled: false }, fontSize: 14, fontFamily: "Consolas, monospace",
                lineHeight: 24, tabSize: 4, padding: { top: 18 }, scrollBeyondLastLine: false, ariaLabel: selected.path }}
            /> : <div className="editor-placeholder">{selected ? "This file is included in the project ZIP." : "Select a file to edit."}</div>}
          </div>
          <div className="problems">
            <div className="bottom-tabs" role="tablist" aria-label="Run output">
              <button role="tab" aria-selected={bottomTab === "problems"} className={bottomTab === "problems" ? "bottom-tab active-bottom-tab" : "bottom-tab"}
                onClick={() => { setBottomTab("problems"); setPanelOpen(!panelOpen || bottomTab !== "problems"); }}>
                <ChevronDown size={14} className={panelOpen && bottomTab === "problems" ? "" : "folded"} /> Problems
                <span className={issues.length ? "issue-count has-error" : "issue-count"}>{issues.length}</span>
              </button>
              <button role="tab" aria-selected={bottomTab === "console"} className={bottomTab === "console" ? "bottom-tab active-bottom-tab" : "bottom-tab"}
                onClick={() => { setBottomTab("console"); setPanelOpen(!panelOpen || bottomTab !== "console"); }}>
                <ChevronDown size={14} className={panelOpen && bottomTab === "console" ? "" : "folded"} /> Console
              </button>
            </div>
            {panelOpen && bottomTab === "problems" && <div className="problem-list" role="tabpanel" aria-live="polite">
              {issues.length === 0 ? <span>No problems reported.</span> : issues.map((issue, index) => {
                const path = issue.path ?? issuePath;
                const source = project.files.find((file) => file.path === path)?.content;
                const current = path && typeof source === "string" && checkedSources.get(path) === source;
                return <div key={index}>
                  <button type="button" onClick={() => goToIssue(issue)}>
                    <CircleAlert size={14} /><span>{issue.message} <small>{issue.path && issue.path !== project.entry ? issue.path + " " : ""}[{issue.line}:{issue.column}]</small></span>
                  </button>
                  {issue.suggestions?.map((suggestion, index) => <button className="problem-suggestion" key={index}
                    type="button" disabled={!current || !suggestion.edits.length} onClick={() => applySuggestion(issue, suggestion)}>
                    Apply fix · {suggestion.message}
                  </button>)}
                </div>;
              })}
            </div>}
            {panelOpen && bottomTab === "console" && <div className="console-list" role="tabpanel" aria-live="polite">
              {consoleLines.length ? consoleLines.map((line, index) => <pre key={index}>{line}</pre>) : <span>Run a Swift program to see its output.</span>}
            </div>}
          </div>
        </section>
        {!consoleMode && <WorkspaceDivider label="Resize phone preview" panelId="phone-preview" side="right"
          resize={resizePreview} reset={() => setPreviewWidth(38)} />}
        {!consoleMode && <section id="phone-preview" className="preview-pane" aria-label="Phone preview">
          <div className="preview-header">
            <h2><Smartphone size={16} /> Preview</h2>
            <select aria-label="Preview size" value={compact ? "compact" : "standard"}
              onChange={(event) => setCompact(event.target.value === "compact")}>
              <option value="standard">iPhone 17 Pro Max</option><option value="compact">Compact zoom</option>
            </select>
          </div>
          <PhoneFrame compact={compact} live={Boolean(interactive)}>
            {interactive ? <InteractivePhone key={revision} {...interactive} files={project.files} /> :
              result ? <PhoneContent key={revision} preview={result} /> :
              <div className="empty-preview"><Smartphone size={24} /><span>{state === "running" ? "Building preview…" : state === "error" ? "See Problems for details" : "Run to see your view"}</span></div>}
          </PhoneFrame>
          <div className="preview-status" role="status"><span className={state} />{entry ? status : "Choose a Swift file for Preview"}</div>
          {filePreview && <div className="preview-entry" role="note">File preview only. Other Swift files are excluded; this is not a full app build.</div>}
          {entry && <div className="preview-entry" title={entry.path}>{entry.path}</div>}
        </section>}
      </main>
      <AiChat open={aiOpen} close={() => setAiOpen(false)} file={selected && typeof selected.content === "string"
        ? { path: selected.path, source: selected.content } : undefined} />
      <footer className="statusbar"><span><Braces size={13} /> SwiftUI Playground</span><span>Swift · UTF-8</span></footer>
    </div>
  );
}
