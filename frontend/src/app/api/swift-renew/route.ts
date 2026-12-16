import { timingSafeEqual } from "node:crypto";
import { Sandbox, Snapshot } from "@vercel/sandbox";
import { getAccounts } from "@/lib/auth";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

const day = 86_400_000;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from("Bearer " + (secret ?? ""));
  if (!secret || auth.length !== expected.length || !timingSafeEqual(auth, expected)) {
    return new Response(null, { status: 401 });
  }

  const seed = process.env.SWIFTLAB_RUNNER_SNAPSHOT;
  const accounts = await getAccounts();
  if (!seed || !accounts) return Response.json({ status: "unconfigured" }, { status: 503 });
  const client = await accounts.pool.connect();
  try {
    await client.query("BEGIN");
    const lock = await client.query<{ locked: boolean }>("SELECT pg_try_advisory_xact_lock(981403123) AS locked");
    if (!lock.rows[0].locked) return Response.json({ status: "already running" });

    const row = (await client.query<{ snapshot_id: string; expires_at: Date }>(
      "SELECT snapshot_id, expires_at FROM swiftlab_runner_snapshot WHERE singleton AND seed_id = $1",
      [seed],
    )).rows[0];
    if (row && row.expires_at.getTime() - Date.now() > 3 * day) {
      return Response.json({ status: "current", expiresAt: row.expires_at });
    }

    const source = await Snapshot.get({ snapshotId: row?.snapshot_id ?? seed });
    // Reserve room for the old and replacement snapshots under Hobby's storage cap.
    if (!source.expiresAt || source.sizeBytes <= 0 || source.sizeBytes > 3_000_000_000) {
      return Response.json({ status: "snapshot outside renewal limits" }, { status: 503 });
    }
    const sandbox = await Sandbox.create({
      source: { type: "snapshot", snapshotId: source.snapshotId },
      persistent: false,
      networkPolicy: "deny-all",
      resources: { vcpus: 1 },
      timeout: 45_000,
    });
    try {
      const check = await sandbox.runCommand("/opt/swiftlab/usr/bin/swiftc", ["--version"]);
      if (check.exitCode || !(await check.stdout()).includes("Swift version 6.2")) throw new Error("Swift check failed");
      const packageManager = await sandbox.runCommand("/opt/swiftlab/usr/bin/swift-run", ["--version"]);
      if (packageManager.exitCode) throw new Error("Swift Package Manager check failed");
      const next = await sandbox.snapshot({ expiration: 7 * day });
      if (next.status !== "created" || !next.expiresAt) throw new Error("Snapshot not ready");
      await client.query(
        "INSERT INTO swiftlab_runner_snapshot (singleton, snapshot_id, expires_at, seed_id) VALUES (true, $1, $2, $3) ON CONFLICT (singleton) DO UPDATE SET snapshot_id = EXCLUDED.snapshot_id, expires_at = EXCLUDED.expires_at, seed_id = EXCLUDED.seed_id",
        [next.snapshotId, next.expiresAt, seed],
      );
      await client.query("COMMIT");
      return Response.json({ status: "renewed", expiresAt: next.expiresAt });
    } finally {
      await sandbox.stop().catch(() => {});
    }
  } catch (error) {
    console.error("Swift snapshot renewal failed", error);
    return Response.json({ status: "failed; current snapshot retained" }, { status: 503 });
  } finally {
    await client.query("ROLLBACK").catch(() => {});
    client.release();
  }
}
