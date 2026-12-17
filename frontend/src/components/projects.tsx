"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { Braces, CodeXml, FolderOpen, Plus, Trash2 } from "lucide-react";
import { importFolder, newProject, type Project, type ProjectSummary } from "@/lib/projects";
import { deleteProject, listProjects, loadProject, saveProject } from "@/lib/project-storage";
import ProjectStudio from "./studio";

const legacyKey = "swiftlab-content-v1";
const activeKey = "swiftlab-open-project";
const draftPrefix = "swiftlab-pending:";
export type Saved = "Saving…" | "Saved locally" | "Saved to account" | "Storage unavailable";
export type DraftEdit = { path: string; content: string };
const localStorageAdapter = { list: listProjects, load: loadProject, save: saveProject, remove: deleteProject, saveLocal: saveProject };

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
  const [showLibrary, setShowLibrary] = useState(true);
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
      setError(accountId && storage.isLocal?.(updated.id)
        ? "Saved in this browser. These changes have not synced to your account yet." : "");
      return true;
    }, (failure: unknown) => {
      if (active.current === updated) {
        if (accountId && storage.saveLocal) {
          return storage.saveLocal(updated).then(() => {
            if (active.current === updated) {
              setSaved("Saved locally");
              setError("Cloud sync is unavailable. Your changes are saved in this browser and will retry when you are online.");
            }
            return true;
          }).catch(() => {
            if (active.current === updated) {
              setSaved("Storage unavailable");
              setError(failure instanceof Error ? failure.message : "Could not save this project.");
            }
            return false;
          });
        }
        setSaved("Storage unavailable");
        setError(failure instanceof Error ? failure.message : String(failure ?? "Could not save this project."));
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
        if (disposed) return;
        const legacy = !accountId && storedValue(legacyKey);
        if (!library.length && legacy) {
          const restored = newProject("Playground", legacy);
          await storage.save(restored);
          try { localStorage.removeItem(legacyKey); } catch { /* Storage may be disabled. */ }
          if (!disposed) setProjects([restored]);
        } else setProjects(library);
      } catch {
        if (!disposed) setError("Could not load projects. Refresh to try again.");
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
    const onPageHide = () => { void flush(); };
    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      disposed = true;
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("visibilitychange", onHidden);
      void flush();
    };
  }, [accountId, flush, persist, savedLabel, selectionKey, storage]);

  useEffect(() => {
    const onOnline = () => {
      if (active.current && storage.isLocal?.(active.current.id)) {
        window.clearTimeout(pending.current);
        pending.current = undefined;
        void persist(active.current);
      } else void flush();
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [flush, persist, storage]);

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
    if (!edit) {
      try { localStorage.removeItem(draftPrefix + updated.id); } catch { /* IndexedDB stores the project. */ }
    }
    void (storage.saveLocal?.(updated) ?? Promise.resolve()).catch(() => {
      if (active.current === updated) setError("Could not save a local recovery copy. Download a ZIP backup.");
    });
    window.clearTimeout(pending.current);
    active.current = updated;
    setProject(updated);
    setSaved("Saving…");
    pending.current = window.setTimeout(() => void flush(), 800);
  }

  async function activate(resolve: () => Project | undefined | Promise<Project | undefined>, store: boolean) {
    if (opening.current) return;
    opening.current = true;
    setBusy(true);
    setError("");
    try {
      if (await flush() === false) throw new Error("Download a ZIP before switching projects.");
      let next = await resolve();
      if (!next) throw new Error("This project could not be opened.");
      const recovered = new Map(drafts(next.id).map(({ path, content }) => [path, content]));
      if (recovered.size) next = { ...next, files: next.files.map((file) =>
        typeof file.content === "string" && recovered.has(file.path) ? { ...file, content: recovered.get(file.path)! } : file) };
      active.current = next;
      setProject(next);
      setShowLibrary(false);
      rememberProject(selectionKey, next.id);
      if (store) {
        setProjects((all) => [...all, { id: next.id, name: next.name, entry: next.entry }]);
        setSaved("Saving…");
        await persist(next);
      } else {
        setSaved(savedLabel(next.id));
        if (recovered.size) await storage.saveLocal(next);
        if (recovered.size || storage.isLocal?.(next.id)) await persist(next);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "This project could not be opened.");
    } finally {
      opening.current = false;
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (opening.current || !window.confirm("Delete this project permanently? This cannot be undone.")) return;
    setError("");
    opening.current = true;
    setBusy(true);
    try {
      await flush();
      await storage.remove(id);
      try {
        localStorage.removeItem(draftPrefix + id);
        for (const key of Object.keys(localStorage)) {
          if (key.startsWith(`swiftlab-app:${id}:`)) localStorage.removeItem(key);
        }
      } catch { /* Storage may be disabled. */ }
      setProjects((all) => all.filter((item) => item.id !== id));
      if (active.current?.id === id) {
        active.current = undefined;
        setProject(undefined);
      }
      if (storedValue(selectionKey) === id) {
        try { localStorage.removeItem(selectionKey); } catch { /* Optional selection preference. */ }
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not delete the project.");
    } finally {
      opening.current = false;
      setBusy(false);
    }
  }

  if (showLibrary) return <ProjectLibrary projects={projects} busy={busy} error={error}
    accountControls={AccountControls && <AccountControls flush={flush} />}
    open={(id) => void activate(() => storage.load(id), false)}
    create={(name) => void activate(() => newProject(name), true)}
    importProject={(files) => void activate(() => importFolder(files), true)}
    remove={(id) => void remove(id)}
  />;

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
    onProjects={() => { void flush(); setShowLibrary(true); }}
    open={(id) => void activate(() => storage.load(id), false)}
    create={(name) => void activate(() => newProject(name), true)}
    importProject={(files) => void activate(() => importFolder(files), true)}
  />;
}

function ProjectLibrary({ projects, busy, error, accountControls, open, create, importProject, remove }: {
  projects: ProjectSummary[];
  busy: boolean;
  error: string;
  accountControls?: ReactNode;
  open: (id: string) => void;
  create: (name: string) => void;
  importProject: (files: File[]) => void;
  remove: (id: string) => void;
}) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const input = useRef<HTMLInputElement>(null);
  function selectFolder(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (files.length) importProject(files);
  }
  return <main className="project-library">
    <header className="library-header">
      <div className="brand"><div className="brand-icon"><CodeXml size={21} /></div><strong>SwiftLab</strong><span>Projects</span></div>
      <div className="top-actions">{accountControls}</div>
    </header>
    <section className="library-content">
      <div className="library-title">
        <div><p className="library-eyebrow">YOUR WORKSPACE</p><h1>My Projects</h1><p>Open a project and continue where you left off.</p></div>
        <div className="library-actions">
          <button type="button" disabled={busy} onClick={() => input.current?.click()}><FolderOpen size={16} /> Open Folder</button>
          <button type="button" className="library-primary" disabled={busy} onClick={() => setCreating(true)}><Plus size={16} /> New Project</button>
          <input hidden multiple type="file" aria-label="Project folder" ref={(element) => {
            element?.setAttribute("webkitdirectory", "");
            input.current = element;
          }} onChange={selectFolder} />
        </div>
      </div>
      {error && <p className="project-error" role="alert">{error}</p>}
      {creating && <form className="library-create" onSubmit={(event) => {
        event.preventDefault();
        const trimmed = name.trim();
        if (trimmed) { create(trimmed); setCreating(false); setName(""); }
      }}>
        <label>Project name<input autoFocus value={name} maxLength={80} onChange={(event) => setName(event.target.value)} placeholder="My Swift app" required /></label>
        <button type="submit" disabled={busy}>Create</button>
        <button type="button" onClick={() => setCreating(false)}>Cancel</button>
      </form>}
      {projects.length ? <div className="project-grid">{projects.map((item) => <article className="project-card" key={item.id}>
        <button className="project-card-open" type="button" disabled={busy} onClick={() => open(item.id)}>
          <span className="project-card-icon"><Braces size={22} /></span><strong title={item.name}>{item.name}</strong>
          <span>{item.entry ?? "No Swift entry file"}</span><span className="project-card-status">Open project</span>
        </button>
        <button className="project-card-delete" type="button" aria-label={`Delete ${item.name}`} title="Delete project" disabled={busy}
          onClick={() => remove(item.id)}><Trash2 size={16} /></button>
      </article>)}</div> : <div className="library-empty">
        <span className="project-card-icon"><Braces size={24} /></span><h2>No projects yet</h2>
        <p>Create a Swift playground or open a folder from your computer to get started.</p>
        <div><button type="button" className="library-primary" onClick={() => setCreating(true)}><Plus size={16} /> New Project</button>
          <button type="button" onClick={() => input.current?.click()}><FolderOpen size={16} /> Open Folder</button></div>
      </div>}
    </section>
  </main>;
}
