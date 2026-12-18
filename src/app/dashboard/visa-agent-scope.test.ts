import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// LIVE-REPAIR-3 — the visa dashboard queried visa_clients / visa_applications with
// `agent_id = business.id`. Every visa row carries agent_id = the owner's user id (that is what
// /visa/clients/new inserts and what every /api/visa route filters on), so the widgets were always
// empty. They now use business.user_id; `business` is loaded with user_id = the signed-in user.
//
// Source-level check: page.tsx is an async server component (cookies, redirect) that a unit test
// cannot render without the Next request scope.
// MUTATION CHECK: change any of the three back to `.eq('agent_id', business.id)` and this goes red.

const src = readFileSync(join(__dirname, 'page.tsx'), 'utf8')
const visaFn = src.slice(src.indexOf('async function VisaDashboard'), src.indexOf('async function TradieProfessionalDashboard'))

describe('VisaDashboard scopes visa rows by the owner user id', () => {
  it('found the VisaDashboard body', () => {
    expect(visaFn.length).toBeGreaterThan(100)
  })
  it('no visa query filters agent_id on the business id', () => {
    expect(visaFn).not.toMatch(/\.eq\('agent_id',\s*business\.id\)/)
  })
  it('all three visa queries filter agent_id on business.user_id', () => {
    expect(visaFn.match(/\.eq\('agent_id',\s*business\.user_id\)/g)).toHaveLength(3)
  })
})
