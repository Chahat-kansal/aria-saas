/**
 * COLUMN-TRUTH — read the answer to a database write.
 *
 * supabase-js does not throw. A refused write comes back as `{ error }`, and a line that ignores it carries on as if
 * the row were saved: a "claim" that failed reads as "somebody else already did it", a screen says "Saved" over
 * nothing. Two ways to read it, by what is still true when it fails:
 *
 *   must(res, what)   nothing has been changed yet, or the save IS the job  → throw, and the route answers 500
 *   noted(res, what)  something real has already happened and cannot be undone → log it, name it, carry on
 *
 * Both return the result, so `const { data } = must(await db.from(…)…, 'the order')` reads the same as before.
 */
type Res = { error: { message: string; code?: string } | null }

export class NotSavedError extends Error {
  constructor(what: string, reason: string, readonly code?: string) {
    super(`${what} was not saved: ${reason}`)
    this.name = 'NotSavedError'
  }
}

export function must<R extends Res>(res: R, what: string): R {
  if (res.error) throw new NotSavedError(what, res.error.message)
  return res
}

/** `problems` collects what the person should be told; send it back as `not_saved`. */
export function noted<R extends Res>(res: R, what: string, problems?: string[]): R {
  if (res.error) {
    console.error(`[not saved] ${what}:`, res.error.message)
    if (problems && !problems.includes(what)) problems.push(what)
  }
  return res
}

/** Additive reply field, absent when everything saved. */
export const notSaved = (problems: string[]): { not_saved?: string[] } => (problems.length ? { not_saved: problems } : {})
