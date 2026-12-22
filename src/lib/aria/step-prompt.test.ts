import { describe, expect, it } from 'vitest'
import { stepPrompt } from './step-prompt'

describe('a Do it button asks for the step, it never says the step is done', () => {
  for (const claim of ["I've confirmed Sip's holiday trading hours", "I'm asking every customer for SMS consent at the till",
    "I've processed a test transaction and confirmed it appears in my Aria dashboard", 'We have updated the menu', 'Done, hours updated']) {
    it(claim, () => {
      const out = stepPrompt(claim, 'Confirm holiday hours before Christmas Eve', 'Update Aria so customers know.')
      expect(out).toBe('Help me with this step now: Confirm holiday hours before Christmas Eve. Update Aria so customers know.')
    })
  }
  it('a real request is sent untouched', () => {
    for (const ok of ['Create a purchase order for oat milk', 'Raise Acai Bowl price to $19', 'I want to reorder milk', 'Is my BAS ready?'])
      expect(stepPrompt(ok, 'x')).toBe(ok)
  })
  it('no title to fall back on: the prompt is kept', () => expect(stepPrompt("I've confirmed", '')).toBe("I've confirmed"))
})
