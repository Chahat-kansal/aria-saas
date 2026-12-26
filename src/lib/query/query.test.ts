// M23 phase 1 — the rules of the one cache, each on a real screen (jsdom) and a pretend server.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { A, B, screens, type Answer, type Call } from './screen-test-kit'
import { worthAnotherTry } from './client'
import { LoadError } from '@/lib/ui/load-json'

vi.setConfig({ testTimeout: 30_000 })   // each opens real screens, and this machine is shared
type S = Awaited<ReturnType<typeof screens>>
let s: S | null = null
afterEach(async () => { await s?.close(); s = null })
const start = async (answer: (c: Call) => Answer) => (s = await screens('', answer))
/** One line of text from one address, and a Reload button. */
const Line = (k: S, url: string, o?: Record<string, unknown>) => function Line() {
  const r = k.X.useRead(url, { what: 'your list', ...o })
  return k.React.createElement('p', null, `${url}=${r.loading ? 'loading' : r.data?.v ?? '-'}${r.error ? ' !' + r.error : ''} `)
}

describe('the one cache', () => {
  it('two parts of a page asking for one thing send one request', async () => {
    const k = await start(() => ({ body: { v: 'one' } })), L = Line(k, '/api/x')
    await k.open(k.React.createElement(L, { key: 1 }), k.React.createElement(L, { key: 2 }))
    expect(k.text()).toBe('/api/x=one /api/x=one ')
    expect(k.asked('/api/x')).toBe(1)
  })

  it('a save makes every open screen read again, at once', async () => {
    let v = 'before'
    const k = await start(c => { if (c.method === 'PATCH') { v = 'after'; return {} } return { body: { v } } })
    await k.open(k.React.createElement(Line(k, '/api/x')), k.React.createElement(Line(k, '/api/y')))
    await k.run(() => k.X.saveFetch('/api/other', { method: 'PATCH', body: '{}' }))
    expect(k.text()).toBe('/api/x=after /api/y=after ')
  })

  it('a refused save changes nothing on screen and asks for nothing', async () => {
    const k = await start(c => (c.method === 'PATCH' ? { status: 409, body: { error: 'No' } } : { body: { v: 'same' } }))
    await k.open(k.React.createElement(Line(k, '/api/x')))
    await k.run(() => k.X.saveFetch('/api/other', { method: 'PATCH', body: '{}' }))
    expect(k.asked('/api/x')).toBe(1)
  })

  it('a read already on its way when the save lands is not believed', async () => {
    let v = 'before', n = 0; const held: Array<() => void> = []
    const k = await start(c => {
      if (c.method === 'POST') { v = 'after'; return {} }
      const now = v; return n++ === 0 ? new Promise(r => held.push(() => r({ body: { v: now } }))) : { body: { v: now } }
    })
    await k.open(k.React.createElement(Line(k, '/api/x')))
    await k.run(() => k.X.saveFetch('/api/other', { method: 'POST', body: '{}' }))
    await k.run(() => held.forEach(f => f()))
    expect(k.text()).toBe('/api/x=after ')
  })

  it('a page with its own load() is told too, and its read on the way is asked again', async () => {
    let v = 'before', n = 0; const held: Array<() => void> = []
    const k = await start(c => {
      if (c.method === 'POST') { v = 'after'; return {} }
      const now = v; return n++ === 0 ? new Promise(r => held.push(() => r({ body: { v: now } }))) : { body: { v: now } }
    })
    const Page = () => {
      const [t, setT] = k.React.useState(''), read = k.X.useReader()
      const load = k.React.useCallback(() => { read('/api/x').then((d: { v: string }) => setT(d.v)).catch((e: Error) => setT('!' + e.message)) }, [read])
      k.React.useEffect(() => { load() }, [load]); k.X.useOnDataChanged(load)
      return k.React.createElement('p', null, t)
    }
    await k.open(k.React.createElement(Page))
    await k.run(() => k.X.saveFetch('/api/other', { method: 'POST', body: '{}' }))
    await k.run(() => held.forEach(f => f()))
    expect(k.text()).toBe('after')
  })

  it('switching business never shows the other one\'s figures, and nothing of it is kept', async () => {
    let k!: S; const wait: Array<() => void> = []
    k = await start(() => (k.kit.active === A ? { body: { v: 'SIP' } } : new Promise(r => wait.push(() => r({ body: { v: 'SECOND' } })))))
    const Switch = () => { const { switchBusiness } = k.X.useBusinessContext(); return k.React.createElement('button', { onClick: () => switchBusiness(k.kit.active === A ? B : A) }, 'Switch') }
    await k.open(k.React.createElement(Line(k, '/api/x')), k.React.createElement(Switch))
    expect(k.text()).toContain('SIP')
    await k.press('Switch')
    expect(k.text()).toContain('loading'); expect(k.text()).not.toContain('SIP')
    await k.run(() => wait.forEach(f => f()))
    expect(k.text()).toContain('SECOND')
    // Back again: asked for afresh, not brought back out of a drawer.
    const n = k.asked('/api/x'); await k.press('Switch')
    expect(k.asked('/api/x')).toBe(n + 1)
  })

  it('the business switched in another tab is followed here', async () => {
    let k!: S; k = await start(() => ({ body: { v: k.kit.active === A ? 'SIP' : 'SECOND' } }))
    await k.open(k.React.createElement(Line(k, '/api/x')))
    await k.run(() => { k.kit.active = B; k.dom.window.dispatchEvent(new k.dom.window.StorageEvent('storage', { key: 'aria_active_business_id', newValue: B })) })
    expect(k.text()).toBe('/api/x=SECOND ')
  })

  it('signing out, or another person signing in, empties it', async () => {
    const k = await start(() => ({ body: { v: 'secret' } }))
    let read: ((u: string) => Promise<unknown>) | null = null
    const Grab = () => { read = k.X.useReader(); return null }
    await k.open(k.React.createElement(Grab))
    await k.sign('SIGNED_IN', { id: 'owner-1' })
    await k.run(() => read!('/api/x')); await k.run(() => read!('/api/x'))
    expect(k.asked('/api/x')).toBe(1)                 // kept
    await k.sign('SIGNED_IN', { id: 'owner-1' }); await k.run(() => read!('/api/x'))
    expect(k.asked('/api/x')).toBe(1)                 // Supabase says SIGNED_IN on every return to the tab: still kept
    await k.sign('SIGNED_OUT', null); await k.run(() => read!('/api/x'))
    expect(k.asked('/api/x')).toBe(2)
    await k.sign('SIGNED_IN', { id: 'someone-else' }); await k.run(() => read!('/api/x'))
    expect(k.asked('/api/x')).toBe(3)
  })

  it('a failure is said once, not ten times, and a screen that says it itself gets no toast', async () => {
    const k = await start(() => ({ status: 403, body: { error: 'Only the owner can see this.' } })), said: string[] = []
    k.dom.window.addEventListener('api-error', e => said.push((e as CustomEvent).detail.message))
    await k.open(...['/api/a', '/api/b', '/api/c'].map(u => k.React.createElement(Line(k, u), { key: u })))
    expect(said).toEqual(['Only the owner can see this.'])
    expect(k.text()).toContain('/api/a=- !Only the owner can see this.')
    expect(k.asked('/api/a')).toBe(1)                 // a refusal is not asked again
    await s!.close()
    const k2 = await start(() => ({ status: 403, body: { error: 'No.' } })), said2: string[] = []
    k2.dom.window.addEventListener('api-error', e => said2.push((e as CustomEvent).detail.message))
    await k2.open(k2.React.createElement(Line(k2, '/api/a', { quiet: true })))
    expect(said2).toEqual([])
  })

  it('a read answered "not signed in" leads to sign-in, but only when nobody is signed in', async () => {
    const k = await start(() => ({ status: 401, body: { error: 'Unauthorized' } }))
    await k.open(k.React.createElement(Line(k, '/api/x')))
    expect(k.left).toEqual([])                        // signed in: this route refused for its own reason
    k.kit.user = null
    await k.run(() => k.X.saveFetch('/api/x', { method: 'POST', body: '{}' }).then(() => k.dom.window.document.dispatchEvent(new k.dom.window.Event('visibilitychange'))))
    expect(k.left).toEqual([])                        // a refused save never throws away what was typed
    await s!.close()
    let k2!: S; k2 = await start(() => { k2.kit.user = null; return { status: 401, body: { error: 'Unauthorized' } } })
    await k2.open(k2.React.createElement(Line(k2, '/api/x')))
    expect(k2.left).toHaveLength(1)
  })
})

describe('trying again', () => {
  it('a read is tried again when the line drops or the server falls over, and not when it is refused', () => {
    expect([0, 500, 503].map(x => worthAnotherTry(new LoadError('x', x)))).toEqual([true, true, true])
    expect([200, 400, 401, 403, 404, 408, 429].some(x => worthAnotherTry(new LoadError('x', x)))).toBe(false)
  })
  it('on a screen: a dropped read comes back by itself; a costly one is asked once; a write is sent once', async () => {
    let n = 0
    const k = await start(c => (c.method === 'POST' && c.url === '/api/pay' ? 'dropped' : c.url === '/api/x' && n++ === 0 ? 'dropped' : c.url === '/api/ai' ? { status: 500 } : { body: { v: 'ok' } }))
    await k.open(k.React.createElement(Line(k, '/api/x')), k.React.createElement(Line(k, '/api/ai', { costly: true, body: { a: 1 } })))
    await k.settle(900)
    expect(k.text()).toContain('/api/x=ok')
    await k.run(() => k.X.saveFetch('/api/pay', { method: 'POST', body: '{}' }))
    await k.settle(900)
    expect(k.asked('/api/ai', 'POST')).toBe(1)
    expect(k.asked('/api/pay', 'POST')).toBe(1)
  })
  it('a save does not make a costly read run again', async () => {
    const k = await start(() => ({ body: { v: 'brief' } }))
    await k.open(k.React.createElement(Line(k, '/api/brief', { costly: true })))
    await k.settle(300) // a slow read lets the ordinary ones go first (turn.ts)
    await k.run(() => k.X.saveFetch('/api/other', { method: 'POST', body: '{}' }))
    expect(k.asked('/api/brief')).toBe(1)
  })
})
