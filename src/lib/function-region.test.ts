import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// SPEED-1 — the functions run beside the database. Without "regions" Vercel uses iad1 (Washington), and
// every Supabase call crossed the Pacific: p50 697 ms from there, 28 ms from Sydney (same endpoint, same
// day, Supabase edge logs 22 Dec 2026). MUTATION: change or remove the region → red.
describe('function region', () => {
  it('vercel.json pins syd1 (the Supabase project is ap-southeast-2, Sydney)', () => {
    const v = JSON.parse(readFileSync(join(__dirname, '..', '..', 'vercel.json'), 'utf8')) as { regions?: string[] }
    expect(v.regions).toEqual(['syd1'])
  })
})
