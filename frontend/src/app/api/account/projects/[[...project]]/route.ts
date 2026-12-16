import { getAccounts } from "@/lib/auth";
import { cloudPayload, maxCloudBytes, projectId } from "@/lib/cloud-project-format";

export const maxDuration = 30;
type Context = { params: Promise<{ project?: string[] }> };

function reply(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "cache-control": "private, no-store" } });
}

async function handle(request: Request, context: Context) {
  try {
    const accounts = await getAccounts();
    if (!accounts) return reply({ message: "Cloud storage is not configured." }, 503);
    const session = await accounts.auth.api.getSession({ headers: request.headers });
    if (!session) return reply({ message: "Sign in to open your cloud projects." }, 401);
    const owner = session.user.id;
    const { pool } = accounts;
    const { project = [] } = await context.params;
    if (request.method === "GET" && project.length === 0) {
      const result = await pool.query(
        "SELECT id, name, entry, revision FROM swiftlab_project WHERE owner_id = $1 ORDER BY updated_at DESC",
        [owner],
      );
      return reply(result.rows);
    }
    const id = projectId.safeParse(project[0]);
    if (project.length !== 1 || !id.success) return reply({ message: "Project not found." }, 404);
    if (request.method === "GET") {
      const result = await pool.query(
        "SELECT id, name, entry, files, revision FROM swiftlab_project WHERE owner_id = $1 AND id = $2",
        [owner, id.data],
      );
      return result.rows[0] ? reply(result.rows[0]) : reply({ message: "Project not found." }, 404);
    }
    if (request.headers.get("origin") !== new URL(process.env.BETTER_AUTH_URL!).origin) {
      return reply({ message: "Invalid project request origin." }, 403);
    }
    if (request.method === "DELETE") {
      await pool.query("DELETE FROM swiftlab_project WHERE owner_id = $1 AND id = $2", [owner, id.data]);
      return reply({ deleted: true });
    }
    if (!request.body || !request.headers.get("content-type")?.startsWith("application/json")) {
      return reply({ message: "Expected a JSON project." }, 415);
    }
    const reader = request.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let length = 0;
    let body = "";
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > maxCloudBytes) {
          await reader.cancel();
          return reply({ message: "Cloud projects have a 3 MiB request limit." }, 413);
        }
        body += decoder.decode(value, { stream: true });
      }
      body += decoder.decode();
    } catch {
      return reply({ message: "Invalid project." }, 400);
    } finally {
      reader.releaseLock();
    }
    let json: unknown;
    try { json = JSON.parse(body); } catch { return reply({ message: "Invalid JSON." }, 400); }
    const payload = cloudPayload.safeParse(json);
    if (!payload.success) return reply({ message: "Invalid project files." }, 400);
    const { name, entry, files, revision } = payload.data;
    const data = [owner, id.data, name, entry, JSON.stringify(files)];
    const result = revision === null
      ? await pool.query(
          "INSERT INTO swiftlab_project (owner_id, id, name, entry, files) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING RETURNING revision",
          data,
        )
      : await pool.query(
          `UPDATE swiftlab_project SET name = $3, entry = $4, files = $5, revision = revision + 1, updated_at = now()
           WHERE owner_id = $1 AND id = $2 AND revision = $6 RETURNING revision`,
          [...data, revision],
        );
    return result.rows[0] ? reply(result.rows[0]) :
      reply({ message: "This project changed in another session. Export your edits before reopening the saved copy." }, 409);
  } catch {
    return reply({ message: "Account storage is temporarily unavailable." }, 503);
  }
}

export { handle as GET, handle as PUT, handle as DELETE };
