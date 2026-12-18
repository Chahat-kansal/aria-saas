import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

// LIVE-REPAIR-3 follow-up — sendReviewRequests built 'https://g.page/' + place_id + '/review',
// which is not a working link for a Place ID. Source-level: the method is private on an agent
// class whose construction pulls in the whole agent runtime.
// MUTATION CHECK: put the g.page line back — both assertions go red.
const src = readFileSync(join(__dirname, 'reputation-defence-agent.ts'), 'utf8')

describe('reputation defence agent review link', () => {
  it("uses Google's write-review URL for the Place ID", () => {
    expect(src).toContain("'https://search.google.com/local/writereview?placeid=' + encodeURIComponent(placeId)")
  })
  it('never builds a g.page/<place_id>/review link', () => {
    expect(src).not.toContain("'https://g.page/' + placeId")
  })
})

// LIVE-REPAIR-3 — RULE 6: review requests are triggered only by completed sales.
// MUTATION CHECK: put the old not-voided filter back — this goes red.
describe('reputation defence agent sale filter', () => {
  it("sendReviewRequests filters status = 'completed', not the old not-voided filter", () => {
    const body = src.slice(src.indexOf('private async sendReviewRequests'))
    expect(body.slice(0, 1500)).toContain(".eq('status', 'completed')")
    expect(src).not.toContain(['.neq(', "'status', ", "'voided')"].join(''))
  })
})
