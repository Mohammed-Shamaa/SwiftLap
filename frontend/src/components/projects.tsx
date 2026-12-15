"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { importFolder, newProject, type Project, type ProjectSummary } from "@/lib/projects";
import { listProjects, loadProject, saveProject } from "@/lib/project-storage";
import ProjectStudio from "./studio";

const legacyKey = "swiftlab-content-v1";
const activeKey = "swiftlab-open-project";
export type Saved = "Saving…" | "Saved locally" | "Storage unavailable";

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

export default function Projects() {
  const [project, setProject] = useState<Project>();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [saved, setSaved] = useState<Saved>("Saving…");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const active = useRef<Project | undefined>(undefined);
  const pending = useRef<number | undefined>(undefined);
  const opening = useRef(true);

  const persist = useCallback(async (updated: Project) => {
    try {
      await saveProject(updated);
      if (active.current === updated) setSaved("Saved locally");
    } catch {
      if (active.current === updated) setSaved("Storage unavailable");
    }
  }, []);

  const flush = useCallback(() => {
    if (pending.current === undefined) return;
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
        const restored = existing ?? newProject("Playground", storedValue(legacyKey) ?? undefined);
        if (disposed) return;
        active.current = restored;
        setProject(restored);
        setProjects(existing ? library : [...library, restored]);
        rememberProject(restored.id);
        if (existing) setSaved("Saved locally");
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

  function update(change: (current: Project) => Project) {
    if (!active.current) return;
    const updated = change(active.current);
    if (updated === active.current) return;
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
    open={(id) => void activate(() => loadProject(id), false)}
    create={(name) => void activate(() => newProject(name), true)}
    importProject={(files) => void activate(() => importFolder(files), true)}
  />;
}
