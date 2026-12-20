import { z } from 'zod'
import { NextResponse } from 'next/server'

export async function validateBody<T extends z.ZodTypeAny>(
  req: Request,
  schema: T,
): Promise<{ data: z.infer<T> } | { error: NextResponse }> {
  try {
    const body = await req.json()
    const result = schema.safeParse(body)
    if (!result.success) {
      return { error: NextResponse.json(
        { error: 'Invalid request', details: result.error.flatten() },
        { status: 400 }
      )}
    }
    return { data: result.data }
  } catch {
    return { error: NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }) }
  }
}

// ── M21 ZOD-BOUNDARY ────────────────────────────────────────────────────────────────────────────
// Everything below was added by M21. validateBody() above is unchanged.
//
// HOW A ROUTE SCHEMA IS WRITTEN (the house rule, so 698 routes end up reading the same way):
//   - `z.object({...}).passthrough()` — unknown keys are kept, never stripped and never refused.
//     An installed app running last week's code may send a field this week's route no longer
//     reads; that is not an error.
//   - A field is OPTIONAL when the handler already answers for its absence (its own 400 message,
//     or a default). The handler's own message stays the one the owner sees.
//   - A field is REQUIRED only when the handler would crash without it. A 400 that names the
//     field beats a 500 that names nothing.
//   - The TYPE is what the boundary enforces. Use the wide primitives below wherever a value
//     really does arrive in more than one form. When in doubt, widen — never narrow.

/** An id as clients really send it: a uuid string, or a number for legacy numeric ids. */
export const zId = z.union([z.string(), z.number()])

/** A number the handler coerces itself (`Number(x)`, `parseFloat(x)`): a number or a numeric string. */
export const zNumeric = z.union([z.number(), z.string()])

/** A flag the handler reads by truthiness: true/false, 'true'/'false', 1/0. */
export const zFlag = z.union([z.boolean(), z.string(), z.number()])

/** A free-form JSON object the handler passes on or stores whole. */
export const zJsonObject = z.record(z.unknown())

function invalid(error: z.ZodError): NextResponse {
  return NextResponse.json(
    { error: 'Invalid request', details: error.flatten() },
    { status: 400 },
  )
}

/**
 * Validates a value that has already been read — a body parsed elsewhere, or an object built
 * from the query string. Same result shape as validateBody().
 */
export function validateInput<T extends z.ZodTypeAny>(
  value: unknown,
  schema: T,
): { data: z.infer<T> } | { error: NextResponse } {
  const result = schema.safeParse(value)
  if (!result.success) return { error: invalid(result.error) }
  return { data: result.data }
}

/**
 * For a route whose body is OPTIONAL — the ones that read `await req.json().catch(() => ({}))`.
 * A missing, empty or unparseable body is treated as `{}`, exactly as those routes did before,
 * and is then validated. A body that IS present must still match the schema.
 */
export async function validateOptionalBody<T extends z.ZodTypeAny>(
  req: Request,
  schema: T,
): Promise<{ data: z.infer<T> } | { error: NextResponse }> {
  let body: unknown = {}
  try {
    body = await req.json()
  } catch {
    body = {}
  }
  if (body === null || body === undefined) body = {}
  return validateInput(body, schema)
}

/**
 * The same parse with NO response attached, for the one place that may not build a response
 * itself: the Ask Aria turn route, where `render()` is the only exit (WALL 9, ask-one-exit-guard).
 * The caller decides what an invalid body means. A body that is not JSON is `{ ok: false }` too.
 */
export async function parseBody<T extends z.ZodTypeAny>(
  req: Request,
  schema: T,
): Promise<{ ok: true; data: z.infer<T> } | { ok: false; issues: z.ZodIssue[] }> {
  let body: unknown
  try {
    body = await req.json()
  } catch {
    return { ok: false, issues: [] }
  }
  const result = schema.safeParse(body)
  if (!result.success) return { ok: false, issues: result.error.issues }
  return { ok: true, data: result.data }
}

// ── M21 B6 — the query-string boundary ───────────────────────────────────────────────────────────
// A route reads its query string through validateQuery() instead of `new URL(req.url).searchParams`.
// The schema names every key the route reads (the house rule above applies: passthrough, optional,
// widen when in doubt). The route keeps reading `searchParams.get('k')` exactly as before, from the
// `params` this returns — the SAME URLSearchParams, so get / getAll / has behave identically.

/** The query string as an object: each key's FIRST value — exactly what `searchParams.get()` returns. */
export function queryObject(params: URLSearchParams): Record<string, string> {
  const out: Record<string, string> = {}
  params.forEach((value, key) => { if (!(key in out)) out[key] = value })
  return out
}

/** Validates the request's query string against a schema. Same result shape as validateBody(), plus `params`. */
export function validateQuery<T extends z.ZodTypeAny>(
  req: Request,
  schema: T,
): { data: z.infer<T>; params: URLSearchParams } | { error: NextResponse } {
  const params = new URL(req.url).searchParams
  const result = validateInput(queryObject(params), schema)
  if ('error' in result) return result
  return { data: result.data, params }
}
