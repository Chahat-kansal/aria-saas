import { describe, it, expect, vi, afterEach } from 'vitest'
import { execSync } from 'node:child_process'
import { createClient } from './supabase-fresh'
afterEach(() => vi.unstubAllGlobals())
describe('every database read is fresh', () => {
  it('a select is sent with cache: no-store', async () => {
    const f = vi.fn(async () => new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } }))
    vi.stubGlobal('fetch', f)
    await createClient('http://db.test', 'k', { auth: { persistSession: false } }).from('businesses').select('id')
    expect((f.mock.calls[0] as unknown as [unknown, RequestInit])[1].cache).toBe('no-store')
  })
  it('no server file builds a client that can keep old answers', () => {
    const raw = execSync(`grep -rlE "import \\{[^}]*\\bcreateClient\\b[^}]*\\} from '@supabase/supabase-js'|import\\('@supabase/supabase-js'\\)" src --include=*.ts --include=*.tsx || true`).toString().split('\n').filter(f => f && !/\.test\.|\/lib\/supabase\.ts$|passkey-|supabase-fresh/.test(f))
    expect(raw).toEqual([])
  })
})
