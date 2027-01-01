import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'

// FIX-ROUND-4B Phase 4 — phone audit rows 29/30: the Revenue Council and Profile pages flagged console
// errors. Proven cause on /dashboard/agents: loadSettings() GETs /api/agents/council/settings, which
// exported only PATCH → a 405 on every visit. Profile: the sign-out group still clipped on a phone.
//
// MUTATION CHECKS (RUN-FIX-ROUND-4B.md):
//  - delete `export const GET` from the route → "the route answers the page's GET" red
//  - drop `w-full sm:w-auto` from the profile header group → "own row on a phone" red

const root = path.join(__dirname, '../../../../../')
const read = (p: string) => readFileSync(path.join(root, p), 'utf8')

describe('Revenue Council settings', () => {
  const route = read('app/api/agents/council/settings/route.ts')
  const page = read('app/dashboard/agents/page.tsx')
  it('the page GETs the route on load', () => {
    expect(page).toContain("const r = await fetch('/api/agents/council/settings').catch(() => null)")
  })
  it('the route answers the page\'s GET', () => {
    expect(route).toMatch(/export const GET = withErrorCapture\('agents\/council\/settings', _GET\)/)
  })
  it('GET is owner-scoped and read-only', () => {
    const get = route.slice(route.indexOf('async function _GET'), route.indexOf('export const GET'))
    expect(get).toContain("if (authErr || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })")
    expect(get).toContain(".eq('user_id', user.id)")
    expect(get).toContain(".eq('business_id', biz.id)")
    expect(get).not.toMatch(/\.(upsert|insert|update|delete)\(/)
  })
  it('the GET returns the shape the page reads (settings.mode)', () => {
    expect(page).toContain('if (d.settings?.mode) setMode(String(d.settings.mode)')
    // MS-OFF-SWITCH: `enabled` is read as well, so the page can show which agents are off. The council row is still what `settings` holds.
    expect(route).toContain("select('agent_type, mode, council_priority, config, updated_at, enabled')"); expect(route).toContain("find(r => r.agent_type === 'council')")
  })
})

describe('Profile header on a phone', () => {
  it('sign-out group takes its own row on a phone', () => {
    const p = read('app/profile/page.tsx')
    expect(p).toContain('className="flex items-center flex-wrap gap-2 min-w-0 max-w-full w-full sm:w-auto"')
  })
})
