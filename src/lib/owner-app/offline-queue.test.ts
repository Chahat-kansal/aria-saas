// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enqueueDecisionAction as keep, flushQueue, needsConnection, pendingActions } from './offline-queue'

/** M186 — the owner answers with no signal. IndexedDB, as little of it as this queue uses. */
type Row = Record<string, unknown>
let store: Map<unknown, Row>, sent: Row[], answer: (b: Row) => Response | Promise<Response>
function fakeIdb() {
  let n = 0
  const req = <T,>(result: T) => { const r: Row = { result }; queueMicrotask(() => (r.onsuccess as (() => void) | undefined)?.()); return r }
  const db = { objectStoreNames: { contains: () => true }, transaction: () => { const t: Row = { objectStore: () => ({ add: (r: Row) => { const id = ++n; store.set(id, { ...r, id }); return req(id) }, delete: (id: unknown) => { store.delete(id); return req(undefined) }, getAll: () => req([...store.values()].map(r => ({ ...r }))) }) }; setTimeout(() => (t.oncomplete as (() => void) | undefined)?.(), 0); return t } }
  return { open: () => req(db) }
}
beforeEach(() => { store = new Map(); sent = []; answer = () => new Response('{}'); vi.stubGlobal('indexedDB', fakeIdb()); vi.stubGlobal('fetch', async (_u: string, o: { body: string }) => { const b = JSON.parse(o.body) as Row; sent.push(b); return answer(b) }) })
afterEach(() => vi.unstubAllGlobals())
const d = (decision_id: string, action: 'approve' | 'decline' = 'approve') => ({ business_id: 'b1', decision_id, decision_title: 't', action })

describe('what may wait on the phone', () => {
  it('money, a step-up, and a yes that sends or cannot be taken back may not', () => {
    const n = (x: object, a: 'approve' | 'decline' = 'approve') => needsConnection(x, a)
    expect([n({ domain: 'money' }), n({ requires_stepup: true }), n({ amount_cents: 100 }), n({ amount_cents: 0 }), n({ kind: 'connector_write', domain: 'growth' })]).toEqual([true, true, true, true, true])
    expect([n({ domain: 'people', kind: 'leave_request', amount_cents: null }), n({ kind: 'connector_write', domain: 'growth' }, 'decline')]).toEqual([false, false])
  })
  it('refused ones are not kept, and a phone that cannot keep it says so', async () => {
    expect(await keep(d('1'), true)).toBe(false); expect(await pendingActions()).toEqual([])
    vi.stubGlobal('indexedDB', undefined); expect(await keep(d('1'), false)).toBe(false)
  })
})
describe('back online', () => {
  it('sent once through the real door, and gone from the phone', async () => {
    await keep(d('1'), false); await keep(d('2', 'decline'), false)
    expect(await flushQueue()).toEqual({ sent: 2, already_handled: 0, failed: 0 })
    expect(sent).toEqual([{ business_id: 'b1', id: '1', action: 'approve' }, { business_id: 'b1', id: '2', action: 'decline' }]); expect(store.size).toBe(0)
  })
  it('changed their mind: only the last answer goes', async () => {
    await keep(d('1', 'approve'), false); await keep(d('1', 'decline'), false)
    await flushQueue(); expect(sent.map(s => s.action)).toEqual(['decline'])
  })
  it('asked for twice at once (the page opened as the signal came back): each answer goes once', async () => {
    await keep(d('1'), false)
    const [a, b] = await Promise.all([flushQueue(), flushQueue()])
    expect(sent).toHaveLength(1); expect(a).toEqual({ sent: 1, already_handled: 0, failed: 0 }); expect(b).toEqual(a)
    await keep(d('2'), false); expect((await flushQueue()).sent).toBe(1) // and it still works afterwards
  })
  it('somebody else dealt with it: theirs stands, it is said, and it is not sent again', async () => {
    answer = () => new Response('{}', { status: 409 }); await keep(d('1'), false)
    expect(await flushQueue()).toEqual({ sent: 0, already_handled: 1, failed: 0 }); expect(store.size).toBe(0)
  })
  it.each([400, 403, 404, 422, 428])('%i can never work, so it leaves the phone and is said', async status => {
    answer = () => new Response('{}', { status }); await keep(d('1'), false)
    expect((await flushQueue()).failed).toBe(1); expect(store.size).toBe(0)
  })
  it.each([500, 503, 401, 429])('%i may pass, so it stays for next time', async status => {
    answer = () => new Response('{}', { status }); await keep(d('1'), false)
    expect((await flushQueue()).failed).toBe(1); expect(store.size).toBe(1)
  })
  it('the signal drops half way: what went is gone, the rest stays', async () => {
    await keep(d('1'), false); await keep(d('2'), false); answer = b => { if (b.id === '2') throw new Error('offline'); return new Response('{}') }
    expect(await flushQueue()).toEqual({ sent: 1, already_handled: 0, failed: 1 }); expect([...store.values()].map(r => r.decision_id)).toEqual(['2'])
  })
})
it('it is really used: the answer screen keeps, and the app sends when it opens and when the signal is back', () => {
  const src = (p: string) => readFileSync(process.cwd() + '/src/components/owner-app/' + p, 'utf8')
  expect(src('DecisionSheet.tsx')).toContain('await enqueueDecisionAction('); expect(src('OwnerPwa.tsx')).toMatch(/const on = \(\) => \{ setOffline\(false\); void send\(\) \}/); expect(src('OwnerPwa.tsx')).toContain('navigator.onLine ? send() : count()')
})
