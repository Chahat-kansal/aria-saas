import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// LIVE-REPAIR-3 — the "Save metrics" button in the social page's metrics modal ignored the
// response, so a 500 from /api/social/posts/[id]/metrics was shown as saved and the modal closed.
// page.tsx cannot export a testable helper (Next rejects extra page exports), so this is a SOURCE
// check of the handler, not a render test: the response must be checked, and the failure branch
// must return before the modal is closed.
//
// MUTATION CHECK: delete the `if (!metricsRes.ok) { ... }` block in page.tsx and the test goes red.

const src = readFileSync(join(__dirname, 'page.tsx'), 'utf8')

describe('social page — metrics modal save', () => {
  it('checks the response and stops before closing the modal on failure', () => {
    const start = src.indexOf("'/api/social/posts/' + metricsModal.postId + '/metrics'")
    expect(start).toBeGreaterThan(-1)
    const handler = src.slice(start, src.indexOf('setSavingMetrics(false)\n              }}', start))
    const check = handler.indexOf('if (!metricsRes.ok)')
    const close = handler.indexOf('setMetricsModal(null)')
    expect(check).toBeGreaterThan(-1)
    expect(close).toBeGreaterThan(check)
    const failBranch = handler.slice(check, close)
    expect(failBranch).toMatch(/alert\(/)
    expect(failBranch).toMatch(/return/)
  })
})
