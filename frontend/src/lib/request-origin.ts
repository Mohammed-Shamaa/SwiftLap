// Standalone Next.js can construct request.url from its internal bind address.
// An explicit public origin keeps the same-origin check strict behind a proxy.
export function hasValidOrigin(request: Request) {
  try {
    const expected = new URL(process.env.SWIFTLAB_WEB_ORIGIN || request.url);
    return ["http:", "https:"].includes(expected.protocol) && !expected.username && !expected.password &&
      request.headers.get("origin") === expected.origin;
  } catch {
    return false;
  }
}
