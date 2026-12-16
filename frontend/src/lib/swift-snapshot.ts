import { getAccounts } from "./auth";

export async function activeSwiftSnapshot(seed: string | undefined) {
  try {
    const accounts = await getAccounts();
    const result = await accounts?.pool.query<{ snapshot_id: string }>(
      "SELECT snapshot_id FROM swiftlab_runner_snapshot WHERE singleton AND expires_at > now()",
    );
    return result?.rows[0]?.snapshot_id ?? seed;
  } catch {
    return seed;
  }
}
