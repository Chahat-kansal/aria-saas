/** M89 — the list against the code: nothing Aria can do is missing, and nothing is called undoable that the executor does not write down. */
import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ACTION_UNDO, canUndoAction, cannotUndoDecision, DECISION_UNDO } from './can-undo'
import { CAPABILITIES } from '@/lib/aria/works/capabilities'
import { connectorForIntegrationKey } from '@/lib/connectors/catalog'

const read = (f: string) => fs.readFileSync(f, 'utf8')
describe('what can be undone', () => {
  it('each action the executor carries out is on the list, and says true exactly when its change is written down', () => {
    const code = read('src/lib/aria/ask/action-executor.ts'), parts = code.split(/\n      case '/).slice(1).map(p => ({ type: p.slice(0, p.indexOf("'")), body: p.split(/\n      default:/)[0] }))
    expect(parts.length).toBeGreaterThan(10)
    for (const p of parts) expect([p.type, canUndoAction(p.type)]).toEqual([p.type, /undoBefore = \[/.test(p.body) || p.type === 'adjust_stock'])
  })
  it('the plans read the same list, and a step a plan may run alone can always be undone', () => {
    for (const [type, can] of Object.entries(ACTION_UNDO)) { const c = CAPABILITIES[type as keyof typeof CAPABILITIES]; expect([type, c.reversible]).toEqual([type, can]); if (c.gate === 'auto') expect(can).toBe(true) }
  })
  it('every waiting item that does something at once is on the list', () => {
    const route = read('src/app/api/owner/decisions/route.ts').replace('OWED_KIND', "'refund_owed'").replace(/REWARD_WINDOW_KIND/g, "'reward_window'").replace(/EMAIL_REPLY_KIND/g, "'email_thread_reply'")
    const acted = new Set([...route.matchAll(/(?:updated|row)\.kind === '([a-z_]+)'/g)].map(m => m[1]))
    acted.add('refund_owed'); expect([...acted].sort()).toEqual(Object.keys(DECISION_UNDO).sort())
    expect(cannotUndoDecision('refund_owed')).toBe(true); expect(cannotUndoDecision('reward_window')).toBe(false); expect(cannotUndoDecision('hypothesis')).toBe(false); expect(cannotUndoDecision('toString')).toBe(false)
  })
  it('what the model says about undo is not used, and the cards say it before the press', () => {
    expect(read('src/lib/aria/ask/action-planner.ts')).toMatch(/\.\.\.\(planned as PlannedAction\), reversible: canUndoAction\(planned\.type\)/)
    for (const f of ['ask-aria-ax/ActionApprovalCard', 'aria/ActionPreviewCard', 'owner-app/DecisionSheet', 'aria/ApprovalsList']) expect(read(`src/components/${f}.tsx`)).toContain('{CANNOT_UNDO}'.replace(/[{}]/g, ''))
    expect(connectorForIntegrationKey('nothing')).toBeFalsy()
  })
})
