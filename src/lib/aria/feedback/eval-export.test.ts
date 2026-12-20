import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { downvoteToDraft, renderReview, maskContacts } from './eval-export'
import type { Downvote } from './downvotes'

/**
 * FEEDBACK-LEARN-1 P3 — 👎 → draft eval case → review file.
 * MUTATION CHECKS: stop masking contacts → "contact details are masked" goes red; let the script write
 * outside scripts/out (or into the eval task files) → "never auto-added" goes red.
 */
const d: Downvote = {
  id: 'f1', conversationId: '0b6f8d3e-1c2a-4b5c-9d8e-7f6a5b4c3d2e', messageTs: '2026-12-20T01:05:00.000Z',
  reasonCode: 'wrong_number', reason: 'call me on 0412 345 678 — GST was left out', ratedAt: '2026-12-20T02:00:00.000Z',
  question: 'What did I take today? email jo@example.com', answer: 'You took $10.50 today.', model: 'claude-sonnet-4-6', provider: 'anthropic',
  anchors: [10.5], answerIncomplete: false,
}

describe('downvoteToDraft', () => {
  it('a 👎 becomes a draft: question, the bad answer, anchors, owner reason; `good` left to a human', () => {
    const x = downvoteToDraft(d)!
    expect(x).toMatchObject({ bad: 'You took $10.50 today.', expectBad: 'hedge', ground: { anchors: [10.5] }, needsHuman: 'good', ownerReason: 'A number is wrong', model: 'claude-sonnet-4-6' })
    expect(x.id).toMatch(/^fb:0b6f8d3e:\d+$/)
    expect(x).not.toHaveProperty('good')
  })
  it('contact details are masked (question, note)', () => {
    const x = downvoteToDraft(d)!
    expect(x.question).toBe('What did I take today? email [email]')
    expect(x.ownerNote).toMatch(/call me on \[phone\]/)
    expect(maskContacts('+61 412 345 678 or (03) 9xxx')).toMatch(/\[phone\]/)
  })
  it('nothing to reproduce (thread lost its question) → no draft', () => {
    expect(downvoteToDraft({ ...d, question: null })).toBeNull()
  })
})

describe('renderReview', () => {
  it('says drafts only, lists each case with the slot for `good`, and counts what was skipped', () => {
    const md = renderReview('business 0b6f8d3e', [downvoteToDraft(d)!], 2, '2026-12-21T00:00:00.000Z')
    expect(md).toMatch(/Drafts only — not in the eval floor/)
    expect(md).toMatch(/2 👎 skipped/)
    expect(md).toMatch(/\*\*good\*\* \(to write\)/)
    expect(md).not.toMatch(/jo@example\.com|0412 345 678/)
  })
})

describe('the script — read-only, drafts never auto-added', () => {
  const src = readFileSync(join(__dirname, '..', '..', '..', '..', 'scripts', 'eval-from-feedback.ts'), 'utf8')
  it('writes only under scripts/out/eval-drafts (gitignored) and nothing to the database', () => {
    expect(src).toMatch(/join\('scripts', 'out', 'eval-drafts'\)/)
    expect(src).not.toMatch(/\.(insert|update|upsert|delete)\(/)
    expect(src).not.toMatch(/evals\/ask\/tasks/)
    const gi = readFileSync(join(__dirname, '..', '..', '..', '..', '.gitignore'), 'utf8')
    expect(gi).toMatch(/^scripts\/out\/$/m)
  })
  it('is wired as npm run eval:from-feedback', () => {
    const pkg = JSON.parse(readFileSync(join(__dirname, '..', '..', '..', '..', 'package.json'), 'utf8')) as { scripts: Record<string, string> }
    expect(pkg.scripts['eval:from-feedback']).toBe('tsx scripts/eval-from-feedback.ts')
  })
})
