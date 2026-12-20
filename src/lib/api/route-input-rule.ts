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

// ── M21 B6 — WALL 11b: a route may not read its query string without a schema ───────────────────
//
// Raw query reads, in every form the route tree uses (measured 21 Dec 2026):
//   1. `new URL(req.url).searchParams`                       (inline)
//   2. `const { searchParams } = new URL(req.url)`           (destructured, with or without other keys)
//   3. `req.nextUrl.searchParams` / `{ searchParams } = req.nextUrl`
//   4. `const url = new URL(req.url)` … `url.searchParams.get(…)` — any local name; writes to an
//      outbound URL (`.set/.append/.delete`) are not reads and are not counted
// A migrated route reads `validateQuery(req, Schema).params` instead, so none of these appear.
// NOT caught, on purpose: `req.url` parsed by hand (string split) — none found on the day the wall
// went up; a regex that guessed at them would be the "claims more than it checks" problem.

const REQ = String.raw`_?(?:req|request)`
const RAW_QUERY_FORMS: RegExp[] = [
  new RegExp(String.raw`new URL\(\s*${REQ}\.url\s*\)\s*\.searchParams`),
  new RegExp(String.raw`\{[^}]*\bsearchParams\b[^}]*\}\s*=\s*new URL\(\s*${REQ}\.url\s*\)`),
  new RegExp(String.raw`\b${REQ}\.nextUrl\.searchParams\b`),
  new RegExp(String.raw`\{[^}]*\bsearchParams\b[^}]*\}\s*=\s*${REQ}\.nextUrl\b`),
]

/** True when the route source reads the request's query string directly, with no schema in front of it. */
export function readsRawQuery(source: string): boolean {
  const s = stripComments(source)
  if (RAW_QUERY_FORMS.some(re => re.test(s))) return true
  // form 4: a local bound to `new URL(req.url)` whose searchParams are read
  const locals = [...s.matchAll(new RegExp(String.raw`(?:const|let)\s+(\w+)\s*=\s*new URL\(\s*${REQ}\.url\s*\)`, 'g'))].map(m => m[1])
  return locals.some(name => new RegExp(String.raw`\b${name}\.searchParams\b(?!\.(?:set|append|delete)\()`).test(s))
}

// ── M21 B6 — WALL 11c: a route may not read a multipart body without a schema ───────────────────
// `req.formData()` / `request.formData()` in a route file. A migrated route reads
// validateForm() / parseForm() from @/lib/api/validate instead.
export const RAW_FORM_READ = /\b_?(?:req|request)(?:\.clone\(\))?\.formData\(\)/

/** True when the route source reads a multipart body directly, with no schema in front of it. */
export function readsRawForm(source: string): boolean {
  return RAW_FORM_READ.test(stripComments(source))
}
