"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { importFolder, newProject, type Project, type ProjectSummary } from "@/lib/projects";
import { listProjects, loadProject, saveProject } from "@/lib/project-storage";
import ProjectStudio from "./studio";

const legacyKey = "swiftlab-content-v1";
const activeKey = "swiftlab-open-project";
const draftPrefix = "swiftlab-pending:";
export type Saved = "Saving…" | "Saved locally" | "Saved to account" | "Storage unavailable";
export type DraftEdit = { path: string; content: string };
const localStorageAdapter = { list: listProjects, load: loadProject, save: saveProject };

function storedValue(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function rememberProject(key: string, id: string) {
  try {
    localStorage.setItem(key, id);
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

export default function Projects({ storage = localStorageAdapter, accountId, AccountControls }: {
  storage?: typeof localStorageAdapter & { isLocal?: (id: string) => boolean };
  accountId?: string;
  AccountControls?: (props: { flush: () => Promise<boolean> | undefined }) => ReactNode;
}) {
  const selectionKey = accountId ? activeKey + ":" + accountId : activeKey;
  const savedLabel = useCallback((id: string) =>
    accountId && !storage.isLocal?.(id) ? "Saved to account" : "Saved locally", [accountId, storage]);
  const [project, setProject] = useState<Project>();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [saved, setSaved] = useState<Saved>("Saving…");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const active = useRef<Project | undefined>(undefined);
  const pending = useRef<number | undefined>(undefined);
  const opening = useRef(true);
  const inFlight = useRef<Promise<boolean> | undefined>(undefined);

  const persist = useCallback((updated: Project) => {
    const task = Promise.resolve(inFlight.current).then(() => storage.save(updated)).then(() => {
      if (active.current !== updated) return true;
      try {
        localStorage.removeItem(draftPrefix + updated.id);
      } catch {
        // IndexedDB has the saved copy.
      }
      setSaved(savedLabel(updated.id));
      setError("");
      return true;
    }, (failure: unknown) => {
      if (active.current === updated) {
        setSaved("Storage unavailable");
        if (accountId) setError(failure instanceof Error ? failure.message : "Cloud save failed.");
      }
      return false;
    });
    inFlight.current = task;
    return task;
  }, [accountId, savedLabel, storage]);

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
        const library = await storage.list();
        const current = library.find((item) => item.id === storedValue(selectionKey)) ?? library[0];
        const existing = current && await storage.load(current.id);
        const recovered = new Map<string, string>(existing && savedLabel(existing.id) === "Saved locally" ? drafts(existing.id).map((edit) => [edit.path, edit.content]) : []);
        const restored = existing ? {
          ...existing,
          files: existing.files.map((file) => {
            const content = recovered.get(file.path);
            return typeof file.content === "string" && content !== undefined ? { ...file, content } : file;
          }),
        } : newProject("Playground", accountId ? undefined : storedValue(legacyKey) ?? undefined);
        if (disposed) return;
        active.current = restored;
        setProject(restored);
        setProjects(existing ? library : [...library, restored]);
        rememberProject(selectionKey, restored.id);
        if (existing && recovered.size === 0) setSaved(savedLabel(restored.id));
        else void persist(restored);
      } catch {
        if (disposed) return;
        const fallback = newProject("Playground", accountId ? undefined : storedValue(legacyKey) ?? undefined);
        active.current = fallback;
        setProject(fallback);
        setProjects([fallback]);
        setSaved("Storage unavailable");
        if (accountId) setError("Could not load cloud projects. Refresh to try again.");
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
  }, [accountId, flush, persist, savedLabel, selectionKey, storage]);

  function update(change: (current: Project) => Project, edit?: DraftEdit) {
    if (!active.current) return;
    const updated = change(active.current);
    if (updated === active.current) return;
    if (edit && savedLabel(updated.id) === "Saved locally") {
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
      if (await flush() === false && accountId) throw new Error("Export your edits before switching projects.");
      active.current = next;
      setProject(next);
      rememberProject(selectionKey, next.id);
      if (store) {
        setProjects((all) => [...all, { id: next.id, name: next.name, entry: next.entry }]);
        setSaved("Saving…");
        await persist(next);
      } else {
        setSaved(savedLabel(next.id));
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
    accountControls={AccountControls && <AccountControls flush={flush} />}
    open={(id) => void activate(() => storage.load(id), false)}
    create={(name) => void activate(() => newProject(name), true)}
    importProject={(files) => void activate(() => importFolder(files), true)}
  />;
}
