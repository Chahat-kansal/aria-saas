import { describe, it, expect, vi, beforeEach } from 'vitest'
const h = vi.hoisted(() => ({ calls: 0, raw: '', ok: true, allowed: true, lists: [] as unknown[], saved: null as unknown, taught: null as unknown }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: {} }))
vi.mock('@/lib/api/with-error-capture', () => ({ withBusinessContext: (_n: string, f: (r: Request, c: unknown, b: unknown) => unknown) => (r: Request) => f(r, {}, { businessId: 'a', userId: 'o' }) }))
vi.mock('@/lib/rate-limit', () => ({ limit: async () => ({ ok: true }) }))
vi.mock('@/lib/aria/cost-guard', () => ({ checkSpendAllowed: async () => ({ allowed: h.allowed, reason: 'Limit reached.' }) }))
vi.mock('@/lib/aria/providers/gemini', () => ({ callGemini: async () => { h.calls++; return { success: h.ok, raw: h.raw, cost_cents: 0 } } }))
vi.mock('@/lib/staff/team-settings', () => ({ readTeamSettings: async () => ({ readable: true, job_lists: h.lists }), saveWorkRules: async (_b: string, p: unknown) => { h.saved = p } }))
vi.mock('./taught', async o => ({ ...(await o<object>()), saveTaughtSkill: async (_b: string, spec: { slash: string }) => { h.taught = spec; return { ok: true, id: '1', slash: spec.slash } } }))
const { readChecklist } = await import('./checklist-read')
const { forAria, forStaff } = await import('./checklist')
const { POST, PUT } = await import('@/app/api/aria/checklist/route')
beforeEach(() => { Object.assign(h, { calls: 0, raw: '', ok: true, allowed: true, lists: [], saved: null, taught: null }) })

describe('S2-2 pasted words become steps, by code', () => {
  it('every way a list is marked, its name, a wrapped line, and a repeat', () => {
    expect(readChecklist('Closing list:\n1. Count the till\n2) Wipe the machine\n   and the wand\n- [ ] Lock up\n☐ Lock up')).toEqual({ name: 'Closing list', steps: ['Count the till', 'Wipe the machine and the wand', 'Lock up'] })
    expect(readChecklist('Lights on\nFridge temp\nOpen the till')).toEqual({ name: null, steps: ['Lights on', 'Fridge temp', 'Open the till'] })
    expect(readChecklist('1. Lights 2. Fridge 3. Till').steps).toEqual(['Lights', 'Fridge', 'Till'])
    expect(readChecklist('- 10 kg of ice\n- 2 trays out').steps).toEqual(['10 kg of ice', '2 trays out']); expect(readChecklist('   ').steps).toEqual([])
  })
  it('too many, or too long for Aria to be told all of it, is said, never cut', () => {
    expect(forAria('X', Array.from({ length: 13 }, (_, i) => 'Step ' + i))).toEqual({ error: expect.stringContaining('This has 13') })
    expect(forAria('X', Array.from({ length: 8 }, () => 'word '.repeat(40)))).toEqual({ error: expect.stringContaining('too long') })
    expect(forAria('Closing list', ['Count the till'])).toMatchObject({ spec: { slash: 'closing-list', steps: ['Count the till'] } }); expect(forStaff('', ['x'])).toHaveProperty('error'); expect(forStaff('x', ['a'.repeat(130)])).toHaveProperty('error')
  })
})
describe('the photo, and saving', () => {
  const photo = () => { const f = new FormData(); f.set('file', new File(['x'], 'a.png', { type: 'image/png' })); return (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://x/', { method: 'POST', body: f })) }
  const put = async (b: object) => { const r = await (PUT as unknown as (r: Request) => Promise<Response>)(new Request('http://x/', { method: 'PUT', body: JSON.stringify(b) })); return { status: r.status, j: await r.json() } }
  it('a photo goes through the same split and saves nothing; over the limit the reader is not called', async () => {
    h.raw = 'Opening\n- Lights\n- [unclear] fridge'; expect(await (await photo()).json()).toEqual({ name: 'Opening', steps: ['Lights', '[unclear] fridge'] }); expect([h.saved, h.taught]).toEqual([null, null])
    h.allowed = false; expect((await photo()).status).toBe(429); expect(h.calls).toBe(1)
  })
  it('no list in it, or no reader, says so', async () => { h.raw = 'NONE'; expect((await photo()).status).toBe(422); h.ok = false; expect((await (await photo()).json()).error).toContain('paste') })
  it('for staff: added beside the lists that are there, never twice under one name, and only when told whose it is', async () => {
    h.lists = [{ id: 'l', name: 'Open', when: 'open', items: [{ id: 'i', title: 'Lights' }] }]
    expect((await put({ name: 'Closing', steps: ['Till', 'Lock'], to: 'staff' })).status).toBe(422); expect((await put({ name: 'open', steps: ['Till'], to: 'staff', when: 'close' })).status).toBe(422); expect(h.saved).toBeNull()
    expect((await put({ name: 'Closing', steps: ['Till', '', 'Lock'], to: 'staff', when: 'close' })).status).toBe(200)
    expect(h.saved).toMatchObject({ lists: [{ name: 'Open' }, { name: 'Closing', when: 'close', items: [{ title: 'Till' }, { title: 'Lock' }] }] })
  })
  it('for Aria: saved as steps she follows', async () => { expect((await put({ name: 'Closing', steps: ['Till'], to: 'aria' })).j).toEqual({ ok: true, slash: 'closing' }); expect(h.taught).toMatchObject({ steps: ['Till'] }) })
})
