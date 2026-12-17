// M21 ZOD-BOUNDARY — WALL 11: a route may not read a request body without a schema.
//
// The predicate lives in src/ so a TEST CAN CALL IT (same reason as agents/service-role-rule.ts).
//
// What it catches: a direct `req.json()` / `request.json()` in a route file. A route that has
// been moved onto the boundary reads its body through validateBody() / validateOptionalBody()
// in src/lib/api/validate.ts, which parse the body against a Zod schema, so the raw read
// disappears from the route file. A raw read that is still there is an unvalidated input.
//
// What it does NOT catch, on purpose (recorded in docs/aria/RUN-M21.md):
//   - query strings (`searchParams`)          — 414 routes, a later batch
//   - multipart bodies (`req.formData()`)     — 25 routes, mostly file uploads
//   - webhook bodies read as text (`req.text()`) and verified by signature
// A guard that claims more than it checks is worse than a narrow one.

/** `req.json()`, `request.json()`, `_req.json()`, `req.clone().json()` — a raw body read. */
export const RAW_BODY_READ = /\b_?(?:req|request)(?:\.clone\(\))?\.json\(\)/

/** Removes block comments and whole-line `//` comments, so a commented-out read is not counted. */
export function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter(line => !/^\s*\/\//.test(line))
    .join('\n')
}

/** True when the route source reads a request body directly, with no schema in front of it. */
export function readsRawBody(source: string): boolean {
  return RAW_BODY_READ.test(stripComments(source))
}
