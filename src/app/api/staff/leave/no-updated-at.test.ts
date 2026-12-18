import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

// LIVE-REPAIR-4 — staff_leave has NO updated_at column (live information_schema, 18 Dec 2026).
// PATCH /api/staff/leave/[id] wrote one, so every Approve/Reject on /dashboard/staff/leave failed.
// This scans every non-test source file for a staff_leave write chain that names updated_at.
//
// MUTATION CHECK: put `updated_at: new Date().toISOString()` back into the [id] route's update
// and this goes red naming that file.

const SRC = join(__dirname, '../../../..')

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith('.d.ts') && name !== 'database.types.ts') out.push(p)
  }
  return out
}

/** Each `.from('staff_leave')` chain, up to the end of its statement. */
function staffLeaveChains(src: string): string[] {
  const chains: string[] = []
  const re = /\.from\(\s*['"`]staff_leave['"`]\s*\)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(src))) {
    const rest = src.slice(m.index + m[0].length)
    const next = rest.search(/\.from\(|\n\s*\n|;\s*\n/)
    chains.push(rest.slice(0, next === -1 ? 2000 : next))
  }
  return chains
}

describe('no staff_leave write names updated_at', () => {
  it('the scanner sees the known writers (so it cannot pass by matching nothing)', () => {
    const files = walk(SRC).filter(f => /\.(insert|update|upsert)\(/.test(staffLeaveChains(readFileSync(f, 'utf8')).join('\n')))
    expect(files.length).toBeGreaterThanOrEqual(5)
  })

  it('no insert/update/upsert chain on staff_leave contains updated_at', () => {
    const offenders: string[] = []
    for (const f of walk(SRC)) {
      for (const chain of staffLeaveChains(readFileSync(f, 'utf8'))) {
        if (/\.(insert|update|upsert)\(/.test(chain) && /\bupdated_at\b/.test(chain)) offenders.push(f.slice(SRC.length + 1))
      }
    }
    expect(offenders).toEqual([])
  })
})
