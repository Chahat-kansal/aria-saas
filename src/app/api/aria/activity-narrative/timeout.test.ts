import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// NARRATIVE-TIMEOUT-1 — the wording call must give up well inside the route's own limit, or the platform
// kills the request and the plain activity list (already built by then) never reaches the owner.
const src = readFileSync(join(__dirname, 'route.ts'), 'utf8')

describe('activity narrative gives up before the route is killed', () => {
  it('model timeout, including retries, leaves at least 5 s of the route budget', () => {
    const budgetMs = Number(/maxDuration = (\d+)/.exec(src)?.[1]) * 1000
    const client = /new Anthropic\(\{([^}]*)\}\)/.exec(src)?.[1] ?? ''
    const timeout = Number(/timeout: ([\d_]+)/.exec(client)?.[1]?.replace(/_/g, ''))
    const retries = Number(/maxRetries: (\d+)/.exec(client)?.[1])
    expect(timeout * (retries + 1)).toBeLessThanOrEqual(budgetMs - 5_000)
  })
})
