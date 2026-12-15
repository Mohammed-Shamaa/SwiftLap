"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { importFolder, newProject, type Project, type ProjectSummary } from "@/lib/projects";
import { listProjects, loadProject, saveProject } from "@/lib/project-storage";
import ProjectStudio from "./studio";

const legacyKey = "swiftlab-content-v1";
const activeKey = "swiftlab-open-project";
const draftPrefix = "swiftlab-pending:";
export type Saved = "Saving…" | "Saved locally" | "Storage unavailable";
export type DraftEdit = { path: string; content: string };

function storedValue(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function rememberProject(id: string) {
  try {
    localStorage.setItem(activeKey, id);
  } catch {
    // Project files are saved independently in IndexedDB.
  }
}

function drafts(id: string): DraftEdit[] {
  try {
    const edits: unknown = JSON.parse(storedValue(draftPrefix + id) ?? "[]");
    return Array.isArray(edits) ? edits.filter((edit): edit is DraftEdit =>
      Boolean(edit && typeof edit.path === "string" && typeof edit.content === "string")) : [];
  } catch {
    return [];
  }
}

export default function Projects() {
  const [project, setProject] = useState<Project>();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [saved, setSaved] = useState<Saved>("Saving…");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const active = useRef<Project | undefined>(undefined);
  const pending = useRef<number | undefined>(undefined);
  const opening = useRef(true);
  const inFlight = useRef<Promise<void> | undefined>(undefined);

  const persist = useCallback((updated: Project) => {
    const task = saveProject(updated).then(() => {
      if (active.current !== updated) return;
      try {
        localStorage.removeItem(draftPrefix + updated.id);
      } catch {
        // IndexedDB has the saved copy.
      }
      setSaved("Saved locally");
    }, () => {
      if (active.current === updated) setSaved("Storage unavailable");
    });
    inFlight.current = task;
    return task;
  }, []);

  const flush = useCallback(() => {
    if (pending.current === undefined) return inFlight.current;
    window.clearTimeout(pending.current);
    pending.current = undefined;
    if (active.current) return persist(active.current);
  }, [persist]);

  useEffect(() => {
    let disposed = false;
    async function start() {
      try {
        const library = await listProjects();
        const current = library.find((item) => item.id === storedValue(activeKey)) ?? library[0];
        const existing = current && await loadProject(current.id);
        const recovered = new Map<string, string>(existing ? drafts(existing.id).map((edit) => [edit.path, edit.content]) : []);
        const restored = existing ? {
          ...existing,
          files: existing.files.map((file) => {
            const content = recovered.get(file.path);
            return typeof file.content === "string" && content !== undefined ? { ...file, content } : file;
          }),
        } : newProject("Playground", storedValue(legacyKey) ?? undefined);
        if (disposed) return;
        active.current = restored;
        setProject(restored);
        setProjects(existing ? library : [...library, restored]);
        rememberProject(restored.id);
        if (existing && recovered.size === 0) setSaved("Saved locally");
        else void persist(restored);
      } catch {
        if (disposed) return;
        const fallback = newProject("Playground", storedValue(legacyKey) ?? undefined);
        active.current = fallback;
        setProject(fallback);
        setProjects([fallback]);
        setSaved("Storage unavailable");
      } finally {
        if (!disposed) {
          opening.current = false;
          setBusy(false);
        }
      }
    }
    void start();
    const onHidden = () => {
      if (document.visibilityState === "hidden") void flush();
    };
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onHidden);
      void flush();
    };
  }, [flush, persist]);

  function update(change: (current: Project) => Project, edit?: DraftEdit) {
    if (!active.current) return;
    const updated = change(active.current);
    if (updated === active.current) return;
    if (edit) {
      try {
        localStorage.setItem(draftPrefix + updated.id, JSON.stringify([
          ...drafts(updated.id).filter((draft) => draft.path !== edit.path), edit,
        ]));
      } catch {
        // Larger edits still persist through the IndexedDB save.
      }
    }
    window.clearTimeout(pending.current);
    active.current = updated;
    setProject(updated);
    setSaved("Saving…");
    pending.current = window.setTimeout(() => void flush(), 400);
  }

  async function activate(resolve: () => Project | undefined | Promise<Project | undefined>, store: boolean) {
    if (opening.current) return;
    opening.current = true;
    setBusy(true);
    setError("");
    try {
      const next = await resolve();
      if (!next) throw new Error("This project could not be opened.");
      await flush();
      active.current = next;
      setProject(next);
      rememberProject(next.id);
      if (store) {
        setProjects((all) => [...all, { id: next.id, name: next.name, entry: next.entry }]);
        setSaved("Saving…");
        await persist(next);
      } else {
        setSaved("Saved locally");
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "This project could not be opened.");
    } finally {
      opening.current = false;
      setBusy(false);
    }
  }

  if (!project) return <main className="studio-start" role="status">Opening SwiftLab…</main>;

  return <ProjectStudio
    key={project.id}
    project={project}
    projects={projects}
    busy={busy}
    saved={saved}
    workspaceError={error}
    update={update}
    commitEdits={flush}
    open={(id) => void activate(() => loadProject(id), false)}
    create={(name) => void activate(() => newProject(name), true)}
    importProject={(files) => void activate(() => importFolder(files), true)}
  />;
}
