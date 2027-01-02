import { describe, expect, it, vi } from 'vitest'
import { execSync } from 'child_process'
import { readFileSync } from 'fs'

vi.mock('./revenue-snapshot', () => ({ getRevenueForWindow: async () => ({ revenue: 100, transaction_count: 1 }) }))
import { healthScore, type HealthInputs } from './health-score'
import { readHealth } from './health-read'

const none: HealthInputs = { stock: { counted: 0, out: 0 }, customers: { visited: 0, lapsed: 0 }, reviews: { all: 0, unanswered: 0 }, visas: { dated: 0, ending: 0 }, takings: { now: 0, before: 0 } }
const good: HealthInputs = { stock: { counted: 10, out: 0 }, customers: { visited: 100, lapsed: 10 }, reviews: { all: 4, unanswered: 0 }, visas: { dated: 2, ending: 0 }, takings: { now: 800, before: 1000 } }

describe('M77 — one business health score', () => {
  it('nothing to measure, or only one thing, is not a number', () => {
    for (const i of [none, { ...none, takings: good.takings }, { ...none, stock: { counted: 3, out: 3 } }]) {
      const h = healthScore(i)
      expect([h.score, h.grade, h.insufficient_data]).toEqual([null, null, true])
      expect(h.line).toMatch(/^Not enough data yet/)
    }
  })
  it('two measured parts are enough, and the rest say they were not counted', () => {
    const h = healthScore({ ...none, takings: good.takings, stock: good.stock })
    expect(h.score).toBe(100)
    expect(h.parts.filter(p => p.state === 'none').map(p => p.key)).toEqual(['customers', 'reviews', 'visas'])
  })
  it('a read that failed gives no score, never "nothing wrong"', () => {
    const h = healthScore({ ...good, stock: null })
    expect([h.score, h.insufficient_data]).toEqual([null, false])
    expect(h.line).toContain('could not read stock')
  })
  it('takes off exactly what its parts say', () => {
    const h = healthScore({ stock: { counted: 9, out: 2 }, customers: { visited: 100, lapsed: 11 }, reviews: { all: 9, unanswered: 9 }, visas: { dated: 1, ending: 1 }, takings: { now: 790, before: 1000 } })
    expect(h.parts.map(p => [p.key, p.points_off])).toEqual([['takings', 15], ['stock', 20], ['customers', 15], ['reviews', 20], ['visas', 20]])
    expect([h.score, h.grade]).toEqual([10, 'D'])
    expect(healthScore(good).score).toBe(100)
  })

  it('the reader: a failed count is unread, and nothing is asked without the business', async () => {
    const asked: string[][] = []
    const db = { from: (t: string) => {
      const q: string[] = [t]; asked.push(q)
      const b: Record<string, unknown> = {}
      for (const m of ['select', 'eq', 'not', 'is', 'lte', 'lt', 'gte', 'order']) b[m] = (...a: unknown[]) => { q.push(m + ':' + a.join(',')); return b }
      b.range = async () => ({ data: [], error: null })
      b.then = (ok: (v: unknown) => unknown) => Promise.resolve(t === 'pos_products' ? { count: null, error: { message: 'x' } } : { count: 1, error: null }).then(ok)
      return b
    } }
    const h = await readHealth(db as never, 'b1')
    expect(h.score).toBeNull()
    expect(h.parts.find(p => p.key === 'stock')!.state).toBe('unread')
    for (const q of asked) expect(q).toContain('eq:business_id,b1')
  })

  // GUARD. A website's SEO score and a stock room's count score are other things, named here so a new one is noticed.
  const OTHER_SCORES = /^src\/(lib\/seo\/|app\/api\/seo\/|app\/dashboard\/seo\/|app\/api\/cron\/seo-crawl\/|app\/dashboard\/warehouse\/health\/)/
  it('nothing else works one out', () => {
    const files = execSync("grep -rliE 'health' src --include=*.ts --include=*.tsx", { encoding: 'utf8' }).split('\n')
      .filter(f => f && !/\.test\.tsx?$|database\.types/.test(f) && !OTHER_SCORES.test(f) && f !== 'src/lib/aria/health-score.ts')
    const bad: string[] = []
    for (const f of files) {
      const src = readFileSync(f, 'utf8')
      src.split('\n').forEach((l, n) => {
        if (/^\s*(\/\/|\*)/.test(l)) return
        // a score built up or down, asked of a model, graded, or taken from a reply
        if (/\bhealth_?score\b\s*[-+]=|business_?health_?score['"]?\s*[:=](?!\s*(?:null|number \| null|health\?\.score))|health\w*\s*=.*>=?\s*\d+\s*\?\s*['"][A-D]['"]/i.test(l)) bad.push(`${f}:${n + 1} ${l.trim()}`)
      })
      if (/let score = 100/.test(src)) bad.push(`${f} counts down from 100`)
    }
    expect(bad).toEqual([])
  })
  it('each place that shows or says it reads the one', () => {
    for (const f of ['src/app/api/aria/business-health-quick/route.ts', 'src/app/api/aria/business-brain/route.ts', 'src/lib/aria/health-signals.ts', 'src/lib/aria-tools.ts'])
      expect(readFileSync(f, 'utf8'), f).toMatch(/readHealth\(/)
  })
})
