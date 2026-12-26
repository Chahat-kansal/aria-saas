import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { afterTheRest, counted, TOGETHER, WAIT_MS } from './turn'

describe('the figures first, the written parts after', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('window', globalThis) })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
  it('a slow read waits for the ordinary ones, then goes', async () => {
    const said: string[] = []; let done = () => {}
    const figures = counted(() => new Promise<void>(r => { done = r })), written = afterTheRest(async () => { said.push('written') })
    await vi.advanceTimersByTimeAsync(1000); expect(said).toEqual([])
    done(); await figures; await vi.advanceTimersByTimeAsync(300); await written; expect(said).toEqual(['written'])
  })
  it('one stuck figure does not hold it for ever', async () => {
    let done = () => {}; const stuck = counted(() => new Promise<void>(r => { done = r })), said = vi.fn(async () => {}), w = afterTheRest(said)
    await vi.advanceTimersByTimeAsync(WAIT_MS + 300); await w; expect(said).toHaveBeenCalledOnce(); done(); await stuck
  })
  it('a few at a time, and one that fails lets the next go', async () => {
    let now = 0, most = 0
    const one = (fail: boolean) => afterTheRest(async () => { now++; most = Math.max(most, now); await new Promise(r => setTimeout(r, 500)); now--; if (fail) throw new Error('x') }).catch(() => 'failed')
    const all = Promise.all([one(true), one(false), one(true), one(false), one(false)])
    await vi.advanceTimersByTimeAsync(6000); expect(await all).toEqual(['failed', undefined, 'failed', undefined, undefined]); expect(most).toBe(TOGETHER)
  })
})
