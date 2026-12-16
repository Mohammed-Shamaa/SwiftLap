import { strFromU8, strToU8 } from "fflate";
import { maxCloudBytes, type cloudPayload } from "./cloud-project-format";
import type { Project, ProjectSummary } from "./projects";
import type { z } from "zod";
import { listProjects, loadProject, saveProject } from "./project-storage";

type Payload = z.infer<typeof cloudPayload>;
type CloudSummary = ProjectSummary & { revision: number };
const endpoint = "/api/account/projects";

async function result<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const problem = await response.json().catch(() => null);
    throw new Error(problem?.message ?? "Cloud storage is temporarily unavailable.");
  }
  return response.json();
}

class CloudSizeError extends Error {
  constructor() {
    super("This project exceeds the 3 MiB cloud save limit. Use Download ZIP to save a copy.");
  }
}

export function createCloudStorage(accountId?: string) {
  const revisions = new Map<string, number>();
  const cloud = {
    async list(): Promise<ProjectSummary[]> {
      return result<CloudSummary[]>(await fetch(endpoint, { cache: "no-store" }));
    },
    async load(id: string): Promise<Project> {
      const project = await result<CloudSummary & { files: Payload["files"] }>(
        await fetch(endpoint + "/" + id, { cache: "no-store" }),
      );
      revisions.set(id, project.revision);
      return {
        id: project.id, name: project.name, entry: project.entry,
        files: project.files.map((file) => ({
          path: file.path,
          content: file.type === "text" ? file.data
            : new Blob([new Uint8Array(strToU8(atob(file.data), true))], { type: file.mime }),
        })),
      };
    },
    async save(project: Project) {
      let total = 0;
      const files: Payload["files"] = [];
      for (const { path, content } of project.files) {
        total += typeof content === "string" ? new TextEncoder().encode(content).byteLength : Math.ceil(content.size / 3) * 4;
        if (total > maxCloudBytes) throw new CloudSizeError();
        if (typeof content === "string") {
          files.push({ path, type: "text", data: content });
        } else {
          files.push({ path, type: "binary", mime: content.type, data: btoa(strFromU8(new Uint8Array(await content.arrayBuffer()), true)) });
        }
      }
      const body = JSON.stringify({ name: project.name, entry: project.entry, revision: revisions.get(project.id) ?? null, files });
      if (new TextEncoder().encode(body).byteLength > maxCloudBytes) {
        throw new CloudSizeError();
      }
      const response = await result<{ revision: number }>(await fetch(endpoint + "/" + project.id, {
        method: "PUT", headers: { "content-type": "application/json" }, body,
      }));
      revisions.set(project.id, response.revision);
    },
  };
  const localIds = new Set<string>();
  return {
    async list() {
      const local = accountId ? await listProjects(accountId).catch(() => []) : [];
      local.forEach(({ id }) => localIds.add(id));
      const remote = await cloud.list().catch((error: unknown) => {
        if (!local.length) throw error;
        return [];
      });
      return [...remote.filter(({ id }) => !localIds.has(id)), ...local];
    },
    isLocal(id: string) {
      return localIds.has(id);
    },
    async load(id: string) {
      return localIds.has(id) ? loadProject(id, accountId) : cloud.load(id);
    },
    async save(project: Project) {
      if (!localIds.has(project.id)) {
        try {
          await cloud.save(project);
          return;
        } catch (error) {
          if (!accountId || !(error instanceof CloudSizeError)) throw error;
        }
      }
      await saveProject(project, accountId);
      localIds.add(project.id);
    },
  };
}
