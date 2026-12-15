import type { Project, ProjectSummary } from "./projects";

const databaseName = "swiftlab-studio";
let databasePromise: Promise<IDBDatabase> | undefined;

function database() {
  databasePromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(databaseName, 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore("summaries", { keyPath: "id" });
      open.result.createObjectStore("files");
    };
    open.onsuccess = () => {
      const db = open.result;
      db.onversionchange = () => {
        db.close();
        databasePromise = undefined;
      };
      resolve(db);
    };
    open.onerror = () => reject(open.error);
  }).catch((error) => {
    databasePromise = undefined;
    throw error;
  });
  return databasePromise;
}

function read<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const db = await database();
  return read(db.transaction("summaries").objectStore("summaries").getAll());
}

export async function loadProject(id: string): Promise<Project | undefined> {
  const db = await database();
  const transaction = db.transaction(["summaries", "files"]);
  const [summary, files] = await Promise.all([
    read(transaction.objectStore("summaries").get(id)),
    read(transaction.objectStore("files").get(id)),
  ]);
  if (summary && files) return { ...summary, files };
}

export async function saveProject(project: Project) {
  const db = await database();
  const transaction = db.transaction(["summaries", "files"], "readwrite");
  const { files, ...summary } = project;
  const done = new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => reject(transaction.error);
  });
  transaction.objectStore("summaries").put(summary);
  transaction.objectStore("files").put(files, summary.id);
  await done;
}
