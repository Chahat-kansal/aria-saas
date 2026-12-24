import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { reportBrowserExport } from './export-beacon'

// SCAM-FIX-1 P5 — the three browser-built staff CSV exports report to the export alarm.
// MUTATION CHECKS: remove the reportBrowserExport call from any of the three pages → its 'hooked'
// case goes red; drop business_id omission → 'omits business_id' goes red.

const fetchMock = vi.fn(async (_u: string, _i?: RequestInit) => new Response('{}'))
beforeEach(() => { fetchMock.mockClear(); vi.stubGlobal('fetch', fetchMock) })

describe('reportBrowserExport', () => {
  it('posts kind, row count and source to /api/security/export-seen', () => {
    reportBrowserExport({ businessId: 'b1', kind: 'staff', rowCount: 12.7, source: 'Staff timesheets CSV' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/security/export-seen')
    expect(JSON.parse(String(init?.body))).toEqual({ business_id: 'b1', kind: 'staff', row_count: 12, source: 'Staff timesheets CSV' })
    expect(init?.keepalive).toBe(true)
  })
  it('omits business_id when the page does not know it (route resolves it)', () => {
    reportBrowserExport({ kind: 'staff', rowCount: 3, source: 'x' })
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).not.toHaveProperty('business_id')
  })
  it('never throws into the download', () => {
    vi.stubGlobal('fetch', () => { throw new Error('offline') })
    expect(() => reportBrowserExport({ kind: 'staff', rowCount: 1, source: 'x' })).not.toThrow()
  })
})

const root = join(__dirname, '..', '..', '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')
describe('browser-built staff exports are hooked', () => {
  it.each([
    ['src/app/dashboard/staff/training/page.tsx', 'function downloadCSV('],
    ['src/app/pos/timesheets/page.tsx', 'function exportCSV('],
  ])('%s reports its CSV inside %s', (file, fnStart) => {
    const src = read(file)
    const i = src.indexOf(fnStart)
    expect(i).toBeGreaterThan(-1)
    const body = src.slice(i, i + 1500)
    expect(body).toMatch(/reportBrowserExport\(\{[^}]*kind: 'staff'/)
  })
  // TEAM-5 — the timesheets page no longer builds its CSV in the browser. The server makes the file and raises the alarm before it answers.
  it('the timesheets week file is made, and reported, by the server', () => {
    const page = read('src/components/staff/TimesheetExport.tsx'), route = read('src/app/api/pos/timesheets/export/route.ts')
    expect(page).not.toContain('new Blob(')
    expect(page).toContain("/api/pos/timesheets/export?start_date=${week}")
    expect(route).toMatch(/await recordDataExport\(\{[^}]*kind: 'staff'/)
    expect(route.indexOf('await recordDataExport(')).toBeLessThan(route.indexOf('Content-Disposition'))
  })
})
