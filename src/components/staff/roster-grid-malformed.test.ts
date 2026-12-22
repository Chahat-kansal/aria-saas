import { describe, it, expect } from 'vitest'
import { build } from 'esbuild'
import path from 'path'

// ROSTER-ONE P3 — every live pos_rosters row (211, 23 Dec 2026) holds hourly entries with no start_time;
// RosterGrid did `s.start_time.slice(...)` on them and crashed the page. Compiled and rendered for real, as
// roster-grid-empty.test.ts does. MUTATION CHECK: iterate `shifts` instead of usableShifts(shifts).shifts.
describe('RosterGrid with malformed rows', () => {
  it('draws the real shift, skips the rest, and an unknown pay rate is not $0', async () => {
    const out = await build({
      entryPoints: [path.resolve(__dirname, 'RosterGrid.tsx')], bundle: true, write: false, format: 'cjs',
      platform: 'node', jsx: 'automatic', external: ['react', 'react-dom', 'react/jsx-runtime', 'next', 'next/*'],
      alias: { '@': path.resolve(__dirname, '../..') }, logLevel: 'silent',
    })
    const { createRequire } = await import('module')
    const req = createRequire(path.resolve(__dirname, '../../../package.json'))
    const mod = { exports: {} as Record<string, unknown> }
    new Function('require', 'module', 'exports', out.outputFiles[0].text)(req, mod, mod.exports)
    const RosterGrid = (mod.exports.default ?? mod.exports) as (props: Record<string, unknown>) => import('react').ReactElement
    const { createElement } = await import('react')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const html = renderToStaticMarkup(createElement(RosterGrid, {
      weekDays: ['2026-12-21', '2026-12-22'], staff: [{ id: 's1', name: 'Ana T', position: 'Barista', color: '#7FB897' }],
      shifts: [
        { day: '2026-12-22', hour: 9, staff_id: 'till-1', staff_name: 'Maya Roberts' }, null,
        { id: 'a', staff_member_id: 's1', staff_name: 'Ana T', start_time: '2026-12-21T09:00:00', end_time: '2026-12-21T17:00:00', break_minutes: 30, hours: 7.5, cost_cents: 0, pay_flags: ['rate_unknown'] },
      ],
      leave: [], availability: [{ staff_member_id: 's1', day_of_week: 1, unavailable_from: '18:00:00', unavailable_until: '20:00:00' }],
      onCellClick: () => {}, onShiftEdit: () => {}, onShiftDelete: () => {},
    }))
    expect(html).toContain('09:00–17:00')
    expect(html).toContain('No pay rate')
    expect(html).toContain('Mon')
    expect(html).toContain('unavail 18:00–20:00')
    expect(html).not.toContain('conflict')
    expect(html).not.toMatch(/undefined|NaN|\[object|Maya/)
  })
})
