/**
 * The figures first, the written parts after. A dashboard used to ask for 25 things in the same second; the ones a model writes held up the
 * ones the owner opened it for (26 Dec 2026: five to eight seconds for a sales total). A slow read waits until the ordinary ones are back, or
 * WAIT_MS, and at most TOGETHER of them run at a time. Nothing is dropped and nothing is asked twice.
 */
export const WAIT_MS = 4000, TOGETHER = 2, SETTLE_MS = 120
let going = 0, slow = 0
const line: Array<() => void> = []
const next = () => { while (slow < TOGETHER && line.length) { slow++; line.shift()!() } }
const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

/** An ordinary read. */
export async function counted<T>(ask: () => Promise<T>): Promise<T> { going++; try { return await ask() } finally { going-- } }

/** A slow one. */
export async function afterTheRest<T>(ask: () => Promise<T>): Promise<T> {
  if (typeof window === 'undefined') return ask()
  const until = Date.now() + WAIT_MS
  do await sleep(SETTLE_MS); while (going > 0 && Date.now() < until)
  await new Promise<void>(r => { line.push(r); next() })
  try { return await ask() } finally { slow--; next() }
}
