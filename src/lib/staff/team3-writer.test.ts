import { beforeEach, describe, expect, it, vi } from 'vitest'
/** TEAM-3 parity rows 124 and 140 — a job ad and a course from the owner's notes, held to what they wrote. MUTATION CHECK: see RUN-TEAM-3.md. */
const model = vi.hoisted(() => ({ calls: [] as Array<Record<string, any>>, reply: {} as unknown, ok: true }))
vi.mock('@/lib/ai/gateway', () => ({ callModel: async (r: Record<string, any>) => { model.calls.push(r); return { ok: model.ok, data: model.reply } } }))
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('./team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('./team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'b1' }))

import { reset, rowsOf } from './team3-fake-db'
import { checkAd, checkCourse, grounded } from './staff-writer'
import { POST as hiring, PUT as settings } from '@/app/api/staff/hiring/route'
import { POST as course } from '@/app/api/training/draft-from-notes/route'

type J = Record<string, any>
const call = async (f: (r: Request) => Promise<Response> | Response, b: J, method = 'POST') => { const r = await f(new Request('http://t', { method, body: JSON.stringify(b) })); return { status: r.status, j: await r.json() as J } }
const NOTES = 'Purge the steam wand. Backflush 5 times with powder, then 5 without. Wipe the group heads. Turn it off by 4 pm.'
beforeEach(() => { model.calls.length = 0; model.ok = true; reset({ businesses: [{ id: 'b1', user_id: 'u-owner', name: 'Sip', slug: 'sip', industry: 'cafe' }], agent_settings: [], training_courses: [], training_lessons: [], training_quiz_questions: [], staff_shifts: [], pos_rosters: [] }) })

describe('held to what the owner wrote', () => {
  it('knows a number that was not in the notes, written either way', () => {
    expect(grounded('Backflush five times.', NOTES)).toBe(true); expect(grounded('3. Wipe the group heads.', NOTES)).toBe(true); expect(grounded('Soak for 20 minutes.', NOTES)).toBe(false); expect(grounded('Do it three times.', NOTES)).toBe(false)
  })
  it('drops invented figures, allergens and protected subjects from an ad', () => {
    const d = checkAd({ about: 'You make coffee on Saturdays. Pay is $35 an hour. We want a young team player.\n\nYou finish by 4 pm.', looking_for: ['Has made coffee', 'Has 3 years behind a machine', 'Knows gluten free baking'], questions: ['How do you clean a wand?', 'Do you have kids?'] }, 'Make coffee Saturdays, done by 4 pm')
    expect(d.about).toBe('You make coffee on Saturdays.\n\nYou finish by 4 pm.'); expect(d.criteria).toEqual(['Has made coffee']); expect(d.questions).toEqual(['How do you clean a wand?']); expect(d.dropped).toBe(5)
  })
  it('drops a quiz question whose right answer was made up, or that has no clear right answer', () => {
    const q = (question: string, options: string[], correct_index: number) => ({ question, options, correct_index })
    expect(checkCourse({ lesson: '1. Purge the wand.\n2. Soak 30 minutes.', quiz: [q('How many times with powder?', ['5', '9'], 0), q('How long to soak?', ['30 minutes', '5'], 0), q('Which first?', ['Purge', 'purge'], 0), q('Which milk is dairy free?', ['Oat', 'Full cream'], 0), q('Bad', ['a', 'b'], 7)] }, NOTES)).toEqual({ lesson: '1. Purge the wand.', quiz: [{ question: 'How many times with powder?', options: ['5', '9'], correct: 0 }], dropped: 3 })
  })
})

describe('the job ad', () => {
  const ask = { action: 'draft_job', title: 'Barista', kind: 'casual', notes: 'Coffee Saturdays, friendly with regulars, done by 4 pm' }
  it('needs the hiring AI switch, refuses a protected subject before any call, and saves nothing', async () => {
    model.reply = { about: 'You make coffee on Saturdays for regulars.', looking_for: ['Friendly'], questions: [] }
    expect((await call(hiring, ask)).status).toBe(400); expect(model.calls).toHaveLength(0); await call(settings, { on: true, ai_on: true }, 'PUT')
    expect((await call(hiring, { ...ask, notes: 'Coffee Saturdays, must be under 25 years of age' })).status).toBe(400); expect(model.calls).toHaveLength(0)
    const { status, j } = await call(hiring, ask); expect(status).toBe(200); expect(j.draft.criteria).toEqual(['Friendly']); expect(model.calls[0]).toMatchObject({ businessId: 'b1', agentKey: 'staff_writer', model: 'haiku' })
    expect(Object.keys((rowsOf('agent_settings')[0].config as J).jobs)).toEqual([])
  })
})

describe('the course', () => {
  it('is saved as a draft with its lesson and quiz', async () => {
    model.reply = { lesson: 'Purge the steam wand, then wipe the group heads.', quiz: [{ question: 'What comes first?', options: ['Purge the wand', 'Turn it off'], correct_index: 0 }] }
    expect((await call(course, { title: 'Closing the machine', notes: NOTES })).j).toMatchObject({ ok: true, quiz_questions: 1 })
    expect(rowsOf('training_courses')[0]).toMatchObject({ status: 'draft', is_mandatory: false, business_id: 'b1' }); expect(rowsOf('training_lessons').map(l => l.type)).toEqual(['text', 'quiz']); expect(rowsOf('training_quiz_questions')[0]).toMatchObject({ correct: 'a' })
  })
  it('saves nothing when nothing usable came back', async () => { model.reply = { lesson: '' }; expect((await call(course, { title: 'Closing the machine', notes: NOTES })).status).toBe(503); expect(rowsOf('training_courses')).toEqual([]) })
})
