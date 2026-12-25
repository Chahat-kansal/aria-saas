import { describe, it, expect } from 'vitest'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { MAIN, MORE } from './team-menu'
const root = 'src/app/dashboard/staff', links = [...MAIN.map(m => m[0]), ...MORE.flatMap(g => g[1].map(i => i[0]))]
describe('TEAM-4 one team menu', () => {
  it('every link opens a real page, once, and no two share a name', () => {
    for (const l of links) expect(existsSync(`${root}${l}/page.tsx`), l).toBe(true)
    const names = [...MAIN.map(m => m[1]), ...MORE.flatMap(g => g[1].map(i => i[1]))]
    expect(new Set(links).size).toBe(links.length); expect(new Set(names).size).toBe(names.length)
  })
  // TEAM-5 — Announcements opens Messages, and the two login pages are reached from the one list of logins on People.
  // TEAM-7 — a person's timecard is opened from their name on Timesheets (and from the roster), never on its own.
  const ELSEWHERE = ['/announcements', '/pos-users', '/inventory-team', '/timecard', '/plan' /* opened from the roster's Hours and wages card; the menus were not to be touched */]
  it('no team page is left out of the menu', () => {
    const pages = readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory() && !['[id]', 'new'].includes(d.name) && existsSync(`${root}/${d.name}/page.tsx`)).map(d => '/' + d.name)
    expect(pages.filter(p => !links.includes(p) && !ELSEWHERE.includes(p))).toEqual([])
  })
  it('a page that is not in the menu is one tap from a page that is', () => {
    const l = readFileSync('src/components/staff/Logins.tsx', 'utf8')
    for (const p of ['/pos-users', '/inventory-team']) expect(l).toContain(`href="/dashboard/staff${p}"`)
    expect(readFileSync(`${root}/timesheets/page.tsx`, 'utf8')).toContain('/dashboard/staff/timecard?staff=')
    expect(readFileSync(`${root}/people/page.tsx`, 'utf8')).toContain('<Logins />')
    expect(readFileSync('src/components/staff/SalesPlanDrawer.tsx', 'utf8')).toContain('href={`/dashboard/staff/plan?week=${week}`}'); expect(readFileSync(`${root}/roster/page.tsx`, 'utf8')).toContain('<SalesPlanDrawer ')
    expect(readFileSync(`${root}/announcements/page.tsx`, 'utf8')).toContain("redirect('/dashboard/staff/messages?to=pin')")
  })
  it('the Staff page has one roster, leave and timesheet: the pages, not copies', () => {
    const s = readFileSync(`${root}/page.tsx`, 'utf8')
    for (const gone of ['/api/aria/staff-schedule', '/api/pos/staff-shifts', '/api/pos/staff-leave', 'roster/publish']) expect(s).not.toContain(gone)
    for (const t of ['schedule', 'timesheets', 'performance', 'leave', 'team']) expect(s).toMatch(new RegExp(`${t}: '/`))
  })
})
