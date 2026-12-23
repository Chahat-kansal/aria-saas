/** POS-1 — the till opens with no internet from the last lists it had, and never mixes two shops. */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const P = '/api/pos/products', S = '/api/pos/settings'
let disk: Map<string, Response>
const cache = {
  match: async (k: string) => disk.get(k)?.clone(), put: async (k: string, r: Response) => { disk.set(k, r) },
  keys: async () => [...disk.keys()], delete: async (k: string) => disk.delete(k),
}
let net: Record<string, unknown> | null
/** A fresh page: the module's memory of what was live is gone, the disk is not. */
const openTill = async () => { vi.resetModules(); return import('./till-memory') }
const settle = () => new Promise(r => setTimeout(r, 5))

beforeEach(() => {
  disk = new Map(); net = { [P]: { business_id: 'b1', products: ['latte'] }, [S]: { name: 'Shop 1' } }
  vi.stubGlobal('caches', { open: async () => cache, delete: async () => { disk.clear(); return true } })
  vi.stubGlobal('fetch', vi.fn(async (u: string) => { if (!net) throw new TypeError('Failed to fetch'); return Response.json(net[u]) }))
})

describe('opening the till', () => {
  it('online it uses the server, and says nothing', async () => {
    const t = await openTill(); expect(await (await t.remembered(P)).json()).toMatchObject({ products: ['latte'] }); expect(t.savedListSince()).toBeNull()
  })
  it('without internet it uses the last lists, and knows how old they are', async () => {
    const a = await openTill(); await a.remembered(P); await a.remembered(S); await settle()
    net = null; const b = await openTill()
    expect(await (await b.remembered(P)).json()).toMatchObject({ products: ['latte'] }); expect(b.savedListSince()).toBeGreaterThan(0)
    net = { [P]: { business_id: 'b1', products: [] } }; await b.remembered(P); expect(b.savedListSince()).toBeNull()
  })
  it('a till already running keeps what it has: the request still fails', async () => {
    const t = await openTill(); await t.remembered(P); await settle(); net = null; await expect(t.remembered(P)).rejects.toThrow('Failed to fetch')
  })
  it('nothing saved: it fails as before', async () => { net = null; await expect((await openTill()).remembered(P)).rejects.toThrow() })
  it('another shop\'s lists are dropped when the shop changed', async () => {
    const a = await openTill(); await a.remembered(P); await a.remembered(S); await settle(); await settle()
    const b = await openTill(); net = { [P]: { business_id: 'b2', products: [] } }; await b.remembered(P); await settle(); net = null
    await expect(b.remembered(S)).rejects.toThrow()
  })
  it('signing out forgets them', async () => {
    const a = await openTill(); await a.remembered(P); await settle(); await a.forgetTill(); net = null; await expect((await openTill()).remembered(P)).rejects.toThrow()
  })
})
