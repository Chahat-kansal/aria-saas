import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { JOB_SAFETY, mayTryAgain } from './job-safety'
import { CRON_WORKFLOW } from './dispatch'

/** M24 — the list of what may be tried again covers every job the dispatchers run, and the engine runs the very same handlers. */
const DIR = 'src/app/api/cron/dispatch/'
const dispatched = new Map<string, string>()
for (const d of readdirSync(DIR)) {
  const src = readFileSync(DIR + d + '/route.ts', 'utf8')
  const from = new Map([...src.matchAll(/import \{ GET as (\w+) \} from '([^']+)'/g)].map(m => [m[1], m[2]]))
  for (const m of src.matchAll(/\{ name: '([^']+)', fn: (\w+)/g)) dispatched.set(m[1], from.get(m[2])!)
}
const loaders = new Map([...readFileSync('src/lib/cron/job-loaders.ts', 'utf8').matchAll(/^ {2}'([^']+)': \(\) => import\('([^']+)'\),$/gm)].map(m => [m[1], m[2]]))
const steps = readFileSync('src/workflows/cron-dispatch.ts', 'utf8')

/** What a job says in its own code that makes a second run visible to somebody. Not a proof of safety, only of the opposite. */
const LOUD = /sendSMS|sendPush|sendAlert|notifyOwner|deliverToOwner|resend\.com|sendgrid|messages\.create|submitBatch|\.insert\(|createDecision|upsertAriaAction|api\.xero/

const loud = (path: string) => LOUD.test(readFileSync(path.replace('@/', 'src/') + '.ts', 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, ''))

describe('M24 — every scheduled job is on the list', () => {
  it('there are 69, and each one says whether it may be tried again, and why', () => {
    expect(dispatched.size).toBe(69)
    expect(Object.keys(JOB_SAFETY).sort()).toEqual([...dispatched.keys()].sort())
    for (const [name, s] of Object.entries(JOB_SAFETY)) expect(s.why.length, name).toBeGreaterThan(10)
  })
  it('the engine loads the same handler the dispatcher calls', () => {
    expect([...loaders].sort()).toEqual([...dispatched].sort())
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
  it('the once-only step is never retried, and only listed jobs go to the other one', () => {
    expect(steps).toMatch(/^runOnce\.maxRetries = 0$/m)
    expect(steps).toMatch(/mayTryAgain\(job\) \? runAgainIfNeeded\(job, scheduledAt\) : runOnce\(job, scheduledAt\)/)
    expect(readFileSync('src/workflows/begin.ts', 'utf8')).toMatch(/^begin\.maxRetries = 0$/m)
  })
  it('the dispatchers start the workflow by an id that exists, and some route imports it so that it is compiled', () => {
    const [, path, name] = CRON_WORKFLOW.workflowId.match(/^workflow\/\/\.\/(.+)\/\/(\w+)$/)!
    expect(readFileSync(path + '.ts', 'utf8')).toContain(`export async function ${name}(`)
    expect(readFileSync('src/app/api/cron/durable-check/route.ts', 'utf8')).toContain(`import '@/${path.slice(4)}'`)
  })
  it('every workflow starts with begin(), which the fallback depends on', () => {
    for (const f of ['cron-dispatch', 'works-plan', 'scheduled-reports', 'durable-check']) expect(readFileSync(`src/workflows/${f}.ts`, 'utf8'), f).toMatch(/'use workflow'\n {2}await begin\(\)\n/)
  })
})
