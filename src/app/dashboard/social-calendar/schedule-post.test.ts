import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { scheduleCalendarPost, normaliseCalendarPost } from './schedule-post'

function res(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response
}

describe('LIVE-REPAIR-3 C1 — social calendar scheduling', () => {
  it('creates via /api/social/posts/create with caption, then PATCHes scheduled_for', async () => {
    const fetchFn = vi.fn()
      .mockResolvedValueOnce(res(200, { post: { id: 'p1' } }))
      .mockResolvedValueOnce(res(200, { post: { id: 'p1' } }))
    const r = await scheduleCalendarPost(fetchFn, { business_id: 'b1', platform: 'instagram', content: 'Hello', scheduled_at: '2026-12-20T01:00:00.000Z' })
    expect(r).toEqual({ ok: true, id: 'p1' })
    expect(fetchFn.mock.calls[0][0]).toBe('/api/social/posts/create')
    expect(JSON.parse(fetchFn.mock.calls[0][1].body)).toEqual({ business_id: 'b1', platform: 'instagram', caption: 'Hello' })
    expect(fetchFn.mock.calls[1][0]).toBe('/api/social/posts')
    expect(fetchFn.mock.calls[1][1].method).toBe('PATCH')
    expect(JSON.parse(fetchFn.mock.calls[1][1].body)).toEqual({ id: 'p1', scheduled_for: '2026-12-20T01:00:00.000Z' })
  })

  it('reports failure when create fails and does not PATCH', async () => {
    const fetchFn = vi.fn().mockResolvedValueOnce(res(404, { error: 'Not found' }))
    const r = await scheduleCalendarPost(fetchFn, { business_id: 'b1', platform: 'instagram', content: 'x', scheduled_at: 'z' })
    expect(r).toEqual({ ok: false, error: 'Not found' })
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('maps the list API shape (caption/scheduled_for) to what the calendar renders', () => {
    const p = normaliseCalendarPost({ id: 'p1', platform: 'facebook', caption: 'Hi', scheduled_for: '2026-12-20T01:00:00Z', status: 'scheduled' })
    expect(p.content).toBe('Hi')
    expect(p.scheduled_at).toBe('2026-12-20T01:00:00Z')
  })

  it('the page no longer POSTs to /api/social/posts (no POST handler there)', () => {
    const page = readFileSync(join(__dirname, 'page.tsx'), 'utf8')
    expect(page).toContain('scheduleCalendarPost(')
    expect(page).toContain('.map(normaliseCalendarPost)')
    expect(page).not.toMatch(/fetch\('\/api\/social\/posts',\s*\{\s*method: 'POST'/)
    const route = readFileSync(join(__dirname, '../../api/social/posts/route.ts'), 'utf8')
    expect(route).not.toMatch(/export const POST/)
  })
})
