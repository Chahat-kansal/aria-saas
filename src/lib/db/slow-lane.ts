import { AsyncLocalStorage } from 'node:async_hooks'
import { laneHook } from './lane-hook'

/**
 * SPEED-2 (27 Dec 2026) — Aria's background thinking never makes the owner's screen wait.
 *
 * Measured live on 26 Dec: opening the dashboard started 60 reads for a one-line remark, 60 for the briefing and 60 for the activity list, in the same
 * second as the owner's own sales and stock. The database is small; everything queued, and pages took 10 to 39 seconds. Work run inside
 * `inSlowLane` sends at most LANE_WIDTH reads at a time from this server. Nothing is skipped: the same reads happen, one after another.
 * Writes and everything outside the lane go straight through.
 */
export const LANE_WIDTH = 4
const scope = new AsyncLocalStorage<true>()
let busy = 0
const waiting: Array<() => void> = []
const next = () => { busy--; const go = waiting.shift(); if (go) { busy++; go() } }

async function take(): Promise<() => void> {
  if (busy < LANE_WIDTH) busy++
  else await new Promise<void>(go => waiting.push(go))
  let done = false
  return () => { if (!done) { done = true; next() } }
}
laneHook.take = () => (scope.getStore() ? take() : null)

export const inSlowLane = <T>(work: () => Promise<T>): Promise<T> => scope.run(true, work)
