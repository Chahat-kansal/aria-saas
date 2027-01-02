import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * PARITY-RESEARCH P3 — the job is reachable, not just present (RULE 16 #1): the Ask surface starts it,
 * the existing durable runner executes it, and the owner routes are scoped to the caller's business.
 * Source-level, because these files need a live session and database to execute.
 */
const root = join(__dirname, '../../../..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

describe('research mode is wired end to end', () => {
  it('the runner branches on spec.kind=research BEFORE the generic deliverable path, on the same route', () => {
    const src = read('src/app/api/aria/process-user-task/route.ts')
    const branch = src.indexOf("if (spec.kind === 'research')")
    const generic = src.indexOf('runJob({') // M46 runs it inside the agent's spending limit
    expect(branch).toBeGreaterThan(0)
    expect(generic).toBeGreaterThan(branch)
    expect(src).toMatch(/runResearchTask\(/)
  })

  it('the start route queues an aria_user_tasks row with spec.kind research and dispatches the runner', () => {
    const src = read('src/app/api/aria/research/route.ts')
    expect(src).toMatch(/withBusinessContext\('aria\/research'/)
    expect(src).toMatch(/spec: \{ kind: 'research'/)
    expect(src).toMatch(/\/api\/aria\/process-user-task/)
    expect(src).toMatch(/waitUntil\(/)
  })

  it('status and cancel are scoped to the caller\'s business and cancel only a live task', () => {
    const src = read('src/app/api/aria/research/[id]/route.ts')
    expect(src).toMatch(/\.eq\('business_id', businessId\)/)
    expect(src).toMatch(/\.in\('status', \['queued', 'running'\]\)/)
    expect(src).toMatch(/withBusinessContext\('aria\/research\/\[id\]'/)
  })

  it('the Ask surface has the Research button and renders the progress card', () => {
    const src = read('src/components/ask-aria-ax/AskAriaTransition.tsx')
    expect(src).toMatch(/fetch\('\/api\/aria\/research'/)
    expect(src).toMatch(/<ResearchJobCard taskId=\{t\.researchTaskId\}/)
    const card = read('src/components/ask-aria-ax/ResearchJobCard.tsx')
    expect(card).toMatch(/method: 'PATCH'/)
    expect(card).toMatch(/\/api\/aria\/deliverables\?id=/)
  })

  it('the store never moves a cancelled task back to running/done', () => {
    const src = read('src/lib/aria/research/store.ts')
    expect(src).toMatch(/\.neq\('status', 'cancelled'\)/)
  })
})
