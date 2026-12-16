import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { Pool } from "pg";

export function accountCapabilities() {
  return {
    enabled: Boolean(process.env.DATABASE_URL && process.env.BETTER_AUTH_SECRET && process.env.BETTER_AUTH_URL),
    google: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
  };
}

function createAccountServices() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4, connectionTimeoutMillis: 8000 });
  pool.on("error", () => console.error("An idle SwiftLab database connection closed."));
  const googleId = process.env.GOOGLE_CLIENT_ID;
  const googleSecret = process.env.GOOGLE_CLIENT_SECRET;
  const auth = betterAuth({
    database: pool,
    baseURL: process.env.BETTER_AUTH_URL,
    secret: process.env.BETTER_AUTH_SECRET,
    emailAndPassword: { enabled: true, minPasswordLength: 8, maxPasswordLength: 128 },
    socialProviders: googleId && googleSecret ? { google: { clientId: googleId, clientSecret: googleSecret } } : {},
    account: { accountLinking: { enabled: false } },
    rateLimit: { enabled: true, storage: "database" },
  });
  return { auth, pool };
}

let services: ReturnType<typeof createAccountServices> | undefined;
let preparing: Promise<void> | undefined;

export async function getAccounts() {
  if (!accountCapabilities().enabled) return null;
  const current = services ??= createAccountServices();
  preparing ??= prepareSchema(current).catch((error) => {
    preparing = undefined;
    throw error;
  });
  await preparing;
  return current;
}

async function prepareSchema({ auth, pool }: ReturnType<typeof createAccountServices>) {
  const lock = await pool.connect();
  try {
    // The transaction keeps a Neon pooled connection pinned while migrations use the pool.
    await lock.query("BEGIN");
    await lock.query("SELECT pg_advisory_xact_lock(981403122)");
    const migration = await getMigrations(auth.options);
    await migration.runMigrations();
    await lock.query(`
      CREATE TABLE IF NOT EXISTS swiftlab_project (
        owner_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        id uuid NOT NULL,
        name text NOT NULL,
        entry text,
        files jsonb NOT NULL,
        revision integer NOT NULL DEFAULT 1,
        updated_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (owner_id, id)
      )
    `);
    await lock.query(`
      CREATE TABLE IF NOT EXISTS swiftlab_runner_snapshot (
        singleton boolean PRIMARY KEY CHECK (singleton),
        snapshot_id text NOT NULL,
        expires_at timestamptz NOT NULL
      )
    `);
    await lock.query("ALTER TABLE swiftlab_runner_snapshot ADD COLUMN IF NOT EXISTS seed_id text");
    await lock.query(`
      CREATE TABLE IF NOT EXISTS swiftlab_ai_usage (
        user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
        day date NOT NULL,
        requests integer NOT NULL,
        PRIMARY KEY (user_id, day)
      )
    `);
    await lock.query("COMMIT");
  } catch (error) {
    await lock.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    lock.release();
  }
}
