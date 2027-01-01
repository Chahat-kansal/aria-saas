import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const SRC = join(__dirname, '..', '..')

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const p = join(dir, e.name)
    if (e.isDirectory()) return files(p)
    return /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [p] : []
  })
}

/**
 * Supabase's signOut() with no scope means EVERYWHERE. "Sign out of this device" called it bare, so
 * signing out on a till also signed the owner out on their phone. Found when one CI suite's logout test
 * kept ending the other suite's session. Every call must now say which it means.
 */
describe('sign-out says which devices it means', () => {
  const calls = files(SRC).flatMap(f =>
    [...readFileSync(f, 'utf8').matchAll(/auth\s*\.signOut\(([^)]*)\)/g)].map(m => ({ f: f.slice(SRC.length + 1), arg: m[1]! })))

  it('finds the calls', () => expect(calls.length).toBeGreaterThan(10))

  it('no call leaves the scope to the default', () => {
    expect(calls.filter(c => !/\bscope\b/.test(c.arg)).map(c => c.f)).toEqual([])
  })
})
