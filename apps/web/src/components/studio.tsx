"use client";

import Editor, { loader, type OnMount } from "@monaco-editor/react";
import { BatteryFull, Braces, ChevronDown, CircleAlert, CodeXml, FolderOpen, Play, Radio, Signal, Smartphone, Wifi } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { editor } from "monaco-editor";
import { initialSource } from "@/lib/sample";
import { MAX_SOURCE_BYTES, parseResponse, type Diagnostic, type Preview } from "@/lib/preview";
import { PhoneContent } from "./phone";

loader.config({ paths: { vs: "/monaco/vs" } });

const storageKey = "swiftlab-content-v1";
type RunState = "ready" | "running" | "success" | "error";
type Saved = "Local draft" | "Saved locally" | "Storage unavailable";

export default function Studio() {
  const [source, setSource] = useState(initialSource);
  const [saved, setSaved] = useState<Saved>("Local draft");
  const [result, setResult] = useState<Preview>();
  const [issues, setIssues] = useState<Diagnostic[]>([]);
  const [state, setState] = useState<RunState>("ready");
  const [revision, setRevision] = useState(0);
  const [compact, setCompact] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);
  const instance = useRef<editor.IStandaloneCodeEditor>(null);
  const monaco = useRef<Parameters<OnMount>[1]>(null);
  const request = useRef<AbortController>(null);

  const run = useCallback(async (code: string) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setState("running");
    setIssues([]);
    try {
      if (new TextEncoder().encode(code).byteLength > MAX_SOURCE_BYTES) {
        throw new Error("ContentView.swift exceeds the 16 KiB preview limit.");
      }
      const response = await fetch("/api/preview", { method: "POST", body: code, signal: controller.signal });
      const parsed = parseResponse(await response.json());
      if (controller.signal.aborted) return;
      setIssues(parsed.diagnostics);
      if (parsed.root) {
        setResult(parsed);
        setRevision((value) => value + 1);
        setState("success");
      } else {
        setResult(undefined);
        setState("error");
        setPanelOpen(true);
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      setIssues([{ message: error instanceof Error && error.message.includes("16 KiB")
        ? error.message : "Could not load the preview. Try running again.", line: 1, column: 1 }]);
      setResult(undefined);
      setState("error");
      setPanelOpen(true);
    }
  }, []);

  useEffect(() => {
    const startup = window.setTimeout(() => {
      let code = initialSource;
      try {
        const stored = localStorage.getItem(storageKey);
        if (stored !== null) {
          code = stored;
          setSource(code);
          setSaved("Saved locally");
        }
      } catch {
        setSaved("Storage unavailable");
      }
      void run(code);
    }, 0);
    return () => {
      window.clearTimeout(startup);
      request.current?.abort();
    };
  }, [run]);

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

  useEffect(() => markIssues(issues), [issues, markIssues]);

  const onMount: OnMount = (editorInstance, api) => {
    instance.current = editorInstance;
    monaco.current = api;
    markIssues(issues);
    editorInstance.addCommand(api.KeyMod.CtrlCmd | api.KeyCode.Enter, () => void run(editorInstance.getValue()));
  };

  function changeSource(next: string | undefined) {
    const code = next ?? "";
    setSource(code);
    request.current?.abort();
    setState("ready");
    setIssues([]);
    try {
      localStorage.setItem(storageKey, code);
      setSaved("Saved locally");
    } catch {
      setSaved("Storage unavailable");
    }
  }

  function goToIssue(issue: Diagnostic) {
    const editorInstance = instance.current;
    if (!editorInstance) return;
    editorInstance.revealLineInCenter(issue.line);
    editorInstance.setPosition({ lineNumber: issue.line, column: issue.column });
    editorInstance.focus();
  }

  const status = { ready: "Ready to run", running: "Running…", success: "Preview up to date", error: "Preview failed" }[state];

  return (
    <div className="studio">
      <header className="topbar">
        <div className="brand"><div className="brand-icon"><CodeXml size={21} /></div><strong>SwiftLab</strong><span>Studio</span></div>
        <div className="top-actions">
          <span className="saved"><Radio size={13} />{saved}</span>
          <button className="run" type="button" onClick={() => void run(source)} disabled={state === "running"}
            title="Run preview (Ctrl or Cmd + Enter)"><Play size={14} fill="currentColor" /> Run</button>
        </div>
      </header>
      <main className="workspace">
        <aside className="explorer" aria-label="File explorer">
          <h2>Explorer</h2>
          <div className="folder"><FolderOpen size={16} /> Playground</div>
          <button className="file selected" type="button" onClick={() => instance.current?.focus()}>
            <Braces size={15} /> ContentView.swift
          </button>
        </aside>
        <section className="editor-pane" aria-label="Swift code editor">
          <div className="tabs"><div className="tab"><Braces size={15} /> ContentView.swift</div></div>
          <div className="editor-surface">
            <Editor
              height="100%" language="swift" value={source} onMount={onMount} onChange={changeSource}
              theme="vs-dark" loading={<span className="editor-loading">Loading editor…</span>}
              options={{ automaticLayout: true, minimap: { enabled: false }, fontSize: 14, fontFamily: "Consolas, monospace",
                lineHeight: 24, tabSize: 4, padding: { top: 18 }, scrollBeyondLastLine: false, ariaLabel: "ContentView.swift" }}
            />
          </div>
          <div className="problems">
            <button type="button" className="problem-toggle" aria-expanded={panelOpen} onClick={() => setPanelOpen(!panelOpen)}>
              <ChevronDown size={14} className={panelOpen ? "" : "folded"} /> Problems
              <span className={issues.length ? "issue-count has-error" : "issue-count"}>{issues.length}</span>
            </button>
            {panelOpen && <div className="problem-list" aria-live="polite">
              {issues.length === 0 ? <span>No problems reported.</span> : issues.map((issue, index) =>
                <button type="button" key={index} onClick={() => goToIssue(issue)}>
                  <CircleAlert size={14} /><span>{issue.message} <small>[{issue.line}:{issue.column}]</small></span>
                </button>)}
            </div>}
          </div>
        </section>
        <section className="preview-pane" aria-label="Phone preview">
          <div className="preview-header">
            <h2><Smartphone size={16} /> Preview</h2>
            <select aria-label="Preview size" value={compact ? "compact" : "standard"}
              onChange={(event) => setCompact(event.target.value === "compact")}>
              <option value="standard">Standard</option><option value="compact">Compact</option>
            </select>
          </div>
          <div className="preview-canvas">
            <div className={compact ? "phone compact" : "phone"}>
              <div className="phone-screen">
                <div className="device-bar" aria-hidden="true"><span>9:41</span><i /><span><Signal size={13} /><Wifi size={13} /><BatteryFull size={17} /></span></div>
                <div className="phone-content">
                  {result ? <PhoneContent key={revision} preview={result} /> :
                    <div className="empty-preview"><Smartphone size={24} /><span>{state === "running" ? "Building preview…" : state === "error" ? "See Problems for details" : "Run to see your view"}</span></div>}
                </div>
                <div className="home-indicator" aria-hidden="true" />
              </div>
            </div>
          </div>
          <div className="preview-status" role="status"><span className={state} />{status}</div>
        </section>
      </main>
      <footer className="statusbar"><span><Braces size={13} /> SwiftUI Playground</span><span>Swift · UTF-8</span></footer>
    </div>
  );
}
