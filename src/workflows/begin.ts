/**
 * M24 — the first step of every workflow: "this run has really begun". It does nothing, so it can never be a reason for the run to fail.
 *
 * It is never retried ON PURPOSE. For a step that allows retries the engine may run the body before its start is written down; for one that does
 * not, it writes the start first, and refuses to for a cancelled run. startDurable() (src/lib/durable/engine.ts) relies on exactly that.
 */
export async function begin(): Promise<void> {
  'use step'
}
begin.maxRetries = 0
