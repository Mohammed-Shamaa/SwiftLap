import { toNextJsHandler } from "better-auth/next-js";
import { getAccounts } from "@/lib/auth";

export const maxDuration = 30;

async function handle(request: Request) {
  let services;
  try {
    services = await getAccounts();
  } catch {
    return Response.json({ message: "Account storage is temporarily unavailable." }, { status: 503 });
  }
  if (!services) {
    if (request.method === "GET" && new URL(request.url).pathname.endsWith("/get-session")) {
      return Response.json(null, { headers: { "cache-control": "no-store" } });
    }
    return Response.json({ message: "Account storage is not configured." }, { status: 503 });
  }
  const handlers = toNextJsHandler(services.auth);
  return request.method === "GET" ? handlers.GET(request) : handlers.POST(request);
}

export { handle as GET, handle as POST };
