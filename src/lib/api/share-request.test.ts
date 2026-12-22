import { describe, it, expect, vi } from 'vitest'
import { shareRequest, forgetRunning } from './share-request'

const deferred = <T,>() => { let ok!: (v: T) => void, no!: (e: unknown) => void; const p = new Promise<T>((a, b) => { ok = a; no = b }); return { p, ok, no } }

// SPEED-1. MUTATION: remove the `if (current) return` line → the first test goes red.
describe('shareRequest', () => {
  it('two callers at the same moment send one request', async () => {
    const d = deferred<number>(); const load = vi.fn(() => d.p)
    const a = shareRequest('k', load), b = shareRequest('k', load)
    d.ok(7)
    expect(await Promise.all([a, b])).toEqual([7, 7])
    expect(load).toHaveBeenCalledTimes(1)
  })
  it('keeps nothing once finished — the next ask goes to the server', async () => {
    const load = vi.fn(async () => load.mock.calls.length)
    expect(await shareRequest('k2', load)).toBe(1)
    expect(await shareRequest('k2', load)).toBe(2)
  })
  it('a failure reaches every caller and is not kept', async () => {
    const d = deferred<number>(); const load = vi.fn(() => d.p)
    const a = shareRequest('k3', load), b = shareRequest('k3', load)
    d.no(new Error('down'))
    await expect(a).rejects.toThrow('down'); await expect(b).rejects.toThrow('down')
    expect(await shareRequest('k3', async () => 1)).toBe(1)
  })
  it('after a write, a read never joins a request that started before it — even when that one ends later', async () => {
    const old = deferred<string>(), fresh = deferred<string>()
    const before = shareRequest('sheets:today', () => old.p)
    forgetRunning('sheets:')
    const load = vi.fn(() => fresh.p)
    const after1 = shareRequest('sheets:today', load)
    old.ok('old'); expect(await before).toBe('old')
    const after2 = shareRequest('sheets:today', load)
    fresh.ok('new')
    expect(await Promise.all([after1, after2])).toEqual(['new', 'new'])
    expect(load).toHaveBeenCalledTimes(1)
  })
})
