import type { Project, ProjectSummary } from "./projects";

const databaseName = "swiftlab-studio";
const databases = new Map<string, Promise<IDBDatabase>>();

function database(accountId?: string) {
  const name = accountId ? databaseName + ":account:" + accountId : databaseName;
  const existing = databases.get(name);
  if (existing) return existing;
  const connection = new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(name, 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore("summaries", { keyPath: "id" });
      open.result.createObjectStore("files");
    };
    open.onsuccess = () => {
      const db = open.result;
      db.onversionchange = () => {
        db.close();
        databases.delete(name);
      };
      resolve(db);
    };
    open.onerror = () => reject(open.error);
  }).catch((error) => {
    databases.delete(name);
    throw error;
  });
  databases.set(name, connection);
  return connection;
}

function read<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function listProjects(accountId?: string): Promise<ProjectSummary[]> {
  const db = await database(accountId);
  return read(db.transaction("summaries").objectStore("summaries").getAll());
}

export async function loadProject(id: string, accountId?: string): Promise<Project | undefined> {
  const db = await database(accountId);
  const transaction = db.transaction(["summaries", "files"]);
  const [summary, files] = await Promise.all([
    read(transaction.objectStore("summaries").get(id)),
    read(transaction.objectStore("files").get(id)),
  ]);
  if (summary && files) return { ...summary, files };
}

export async function saveProject(project: Project, accountId?: string) {
  const db = await database(accountId);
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

export async function deleteProject(id: string, accountId?: string) {
  const db = await database(accountId);
  const transaction = db.transaction(["summaries", "files"], "readwrite");
  const done = new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => reject(transaction.error);
  });
  transaction.objectStore("summaries").delete(id);
  transaction.objectStore("files").delete(id);
  await done;
}
