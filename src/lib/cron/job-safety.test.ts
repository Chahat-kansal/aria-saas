import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { JOB_SAFETY, mayTryAgain } from './job-safety'

/** M24 — the list of what may be tried again covers every job the dispatchers run. */
const DIR = 'src/app/api/cron/dispatch/'
const dispatched = new Map<string, string>()
for (const d of readdirSync(DIR)) {
  const src = readFileSync(DIR + d + '/route.ts', 'utf8')
  const from = new Map([...src.matchAll(/import \{ GET as (\w+) \} from '([^']+)'/g)].map(m => [m[1], m[2]]))
  for (const m of src.matchAll(/\{ name: '([^']+)', fn: (\w+)/g)) dispatched.set(m[1], from.get(m[2])!)
}

/** What a job says in its own code that makes a second run visible to somebody. Not a proof of safety, only of the opposite. */
const LOUD = /sendSMS|sendPush|sendAlert|notifyOwner|deliverToOwner|resend\.com|sendgrid|messages\.create|submitBatch|\.insert\(|createDecision|upsertAriaAction|api\.xero/

const loud = (path: string) => LOUD.test(readFileSync(path.replace('@/', 'src/') + '.ts', 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, ''))

describe('M24 — every scheduled job is on the list', () => {
  it('there are 75, and each one says whether it may be tried again, and why', () => {
    expect(dispatched.size).toBe(75) // 71st: memory-consolidate, M138. 72nd: till-drafts, M204. 73rd: data-checks, M146. goal-check, MS-GOALS. 75th: peer-figures, BEAT-THEM-1
    expect(Object.keys(JOB_SAFETY).sort()).toEqual([...dispatched.keys()].sort())
    for (const [name, s] of Object.entries(JOB_SAFETY)) expect(s.why.length, name).toBeGreaterThan(10)
  })
  it('no job that sends, pays or adds rows is marked as safe', () => {
    const safe = Object.keys(JOB_SAFETY).filter(mayTryAgain)
    expect(safe.length).toBeGreaterThan(5)
    expect(safe.filter(n => loud(dispatched.get(n)!))).toEqual([])
    // The check can see something: it does catch jobs of the other kind.
    expect([...dispatched].filter(([n, p]) => !mayTryAgain(n) && loud(p)).length).toBeGreaterThan(20)
  })
  it('a job nobody has listed is tried once', () => expect(mayTryAgain('brand-new-job')).toBe(false))
})

describe('M24 — what the engine is told', () => {
  it('the scheduled jobs stay out of the build a second time: no workflow file reaches them', () => {
    for (const f of readdirSync('src/workflows')) expect(readFileSync('src/workflows/' + f, 'utf8'), f).not.toMatch(/app\/api|lib\/cron/)
    expect(readFileSync('src/workflows/begin.ts', 'utf8')).toMatch(/^begin\.maxRetries = 0$/m)
  })
  it('every workflow starts with begin(), which the fallback depends on', () => {
    for (const f of ['works-plan', 'scheduled-reports', 'durable-check']) expect(readFileSync(`src/workflows/${f}.ts`, 'utf8'), f).toMatch(/'use workflow'\n {2}await begin\(\)\n/)
  })
})
