/**
 * EXTERNAL-1 — run a database write without making the visitor wait for it.
 *
 * `void supabaseAdmin.from(x).insert(y)` looks like fire-and-forget and is not: a Supabase query is only sent
 * when something awaits it or calls .then(). Those lines had never written a row (an opened invoice was never
 * marked as opened; a failed order step was never logged). This sends the query, keeps the server alive until
 * it is done, and logs a refusal.
 */
import { waitUntil } from '@vercel/functions'

export function runLater(query: PromiseLike<{ error: { message: string } | null }>, label: string): void {
  waitUntil(Promise.resolve(query).then(
    ({ error }) => { if (error) console.error(`[${label}] write refused:`, error.message) },
    (e: unknown) => console.error(`[${label}] write failed:`, (e as Error)?.message),
  ))
}
