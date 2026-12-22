// EXTERNAL-1 — "You're unsubscribed" is shown only when it was saved; a bad link gets words, not JSON.
import { beforeEach, expect, it, vi } from 'vitest'
const h = vi.hoisted(() => ({ error: null as { message: string } | null }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => ({ upsert: async () => ({ error: h.error }) }) } }))
vi.mock('@/lib/security/rate-limit', () => ({ rateLimit: async () => ({ allowed: true }), tooManyRequests: () => null, clientIp: () => '1' }))
vi.mock('@/emails/UnsubscribedPage', () => ({ UnsubscribedPage: () => 'You are unsubscribed and will no longer receive marketing emails' }))
import { signUnsubToken } from '@/lib/unsubscribe-token'
import { GET } from './route'
const open = async (t: string) => { const r = await GET(new Request('https://x/api?token=' + encodeURIComponent(t))); return { status: r.status, type: r.headers.get('content-type'), text: await r.text() } }
const good = signUnsubToken({ b: 'b1', e: 'a@b.co' })
beforeEach(() => { h.error = null })
it('saved: confirms', async () => { const r = await open(good); expect(r.status).toBe(200); expect(r.text).toContain('unsubscribed') })
it('refused by the database: does not confirm', async () => { h.error = { message: 'nope' }; const r = await open(good); expect(r.status).toBe(500); expect(r.text).toContain('could not save'); expect(r.text).not.toContain('longer receive') })
it('a changed link: a readable page', async () => { const r = await open(good + 'x'); expect(r.status).toBe(400); expect(r.type).toContain('text/html'); expect(r.text).toContain('not valid') })
