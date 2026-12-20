import { AsyncLocalStorage } from 'node:async_hooks'

/**
 * PARITY-FEAT-1 P2 (parity A14) — "THIS TURN IS A PRIVATE CHAT", visible to everything the turn runs.
 *
 * The database can delete an incognito thread on time (aria_purge_expired_incognito), but it cannot
 * keep the thread's TEXT out of the places a turn writes on its way through: memory, the daily
 * conversation summary, and aria_ai_calls.request_summary (that log has no conversation id, so the
 * purge cannot reach it). Those writers live a dozen calls deep across 22 lanes; threading a flag
 * through every signature is the 22-site refactor this codebase keeps refusing for good reason.
 *
 * So the ask route runs each turn inside a scope whose store is a MUTABLE object. The parse step marks
 * it private once it knows the thread is incognito, and every async continuation of the turn —
 * including fire-and-forget memory writes started inside it — reads the same object.
 *
 * Outside any scope (crons, other routes) `isPrivateTurn()` is false; those paths check the
 * conversation row itself (memory/write-gate.ts).
 */
interface TurnPrivacy {
  private: boolean
  /** PARITY-FEAT-1 P4 — the goal this chat sits in, if any (set by the ask route's parse step). */
  goal?: TurnGoal | null
}

/** What a chat inside a goal is told about it. Owner-entered fields only — never a computed figure. */
export interface TurnGoal {
  id: string
  title: string
  instructions: string | null
  target_metric: string | null
  target_value: number | null
  target_unit: string | null
  baseline_value: number | null
  period_start: string | null
  period_end: string | null
  status: string
}

const store = new AsyncLocalStorage<TurnPrivacy>()

/** Run `fn` inside a fresh, not-yet-private turn scope. */
export function runInTurnScope<T>(fn: () => T): T {
  return store.run({ private: false }, fn)
}

/** Mark the current turn private. A no-op outside a scope (nothing to mark). Never un-marks. */
export function markTurnPrivate(): void {
  const s = store.getStore()
  if (s) s.private = true
}

/** PARITY-FEAT-1 P4 — attach the chat's goal to this turn. A no-op outside a scope. */
export function setTurnGoal(goal: TurnGoal | null): void {
  const s = store.getStore()
  if (s) s.goal = goal
}

export function turnGoal(): TurnGoal | null {
  return store.getStore()?.goal ?? null
}

export function isPrivateTurn(): boolean {
  return store.getStore()?.private === true
}

/** What a log line says instead of a private chat's words. */
export const PRIVATE_SUMMARY = '[private chat]'

/** A summary that may hold chat text: kept as-is, unless this is a private turn. */
export function privateSafe<T extends string | null | undefined>(summary: T): T | string {
  return isPrivateTurn() && summary != null ? PRIVATE_SUMMARY : summary
}
