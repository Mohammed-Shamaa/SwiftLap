import { accountCapabilities } from "@/lib/auth";

export function GET() {
  return Response.json(accountCapabilities(), { headers: { "cache-control": "no-store" } });
}
