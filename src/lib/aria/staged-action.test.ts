import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { stagedTap, rejectSettled, stagedShownState, BUSY_NOTE, NO_CONVERSATION_NOTE, CANCEL_FAILED_NOTE } from './staged-action'

/**
 * FIX-SWEEP-A PHASE 6 — AriaFloatingPanel and POS Ask no longer drop a staged action. They render
 * StagedActionCard (the same ActionApprovalCard as the default surface); each tap is decided here.
 * Nothing executes on its own: Approve hands the host `confirm` to send as a turn, Reject names the
 * clear-only route.
 */

describe('stagedTap', () => {
  it('Approve → the host sends `confirm` on the conversation; nothing else', () => {
    const o = stagedTap('approve', { conversationId: 'c1' })
    expect(o).toEqual({ state: 'approved', note: null, send: 'confirm' })
    expect(o.request).toBeUndefined()
  })

  it('Approve while the host is busy sends nothing and says so', () => {
    expect(stagedTap('approve', { conversationId: 'c1', busy: true })).toEqual({ note: BUSY_NOTE })
    expect(stagedTap('save_plan', { conversationId: 'c1', busy: true })).toEqual({ note: BUSY_NOTE })
  })

  it('Approve with no conversation sends nothing', () => {
    expect(stagedTap('approve', { conversationId: null })).toEqual({ state: 'error', note: NO_CONVERSATION_NOTE })
  })

  it('Save as plan → the save-plan sentinel, never `confirm`', () => {
    expect(stagedTap('save_plan', { conversationId: 'c1' }).send).toBe('[ARIA_SAVE_PLAN]')
  })

  it('Reject → the cancel route only, and no turn is sent', () => {
    const o = stagedTap('reject', { conversationId: 'c1' })
    expect(o.request).toEqual({ url: '/api/aria/ask/action', body: { intent: 'cancel', conversation_id: 'c1' } })
    expect(o.send).toBeUndefined()
    expect(JSON.stringify(o.request?.body)).not.toMatch(/confirm|yes/)
  })

  it('Edit → prefill only', () => {
    const o = stagedTap('edit', { conversationId: 'c1' })
    expect(o.prefill).toBe('Change it: ')
    expect(o.send).toBeUndefined()
    expect(o.request).toBeUndefined()
  })
})

describe('rejectSettled', () => {
  it('only an explicit `cancelled` counts as rejected', () => {
    expect(rejectSettled(true, { status: 'cancelled' }).state).toBe('rejected')
    expect(rejectSettled(true, { status: 'cancel_failed' })).toEqual({ state: 'error', note: CANCEL_FAILED_NOTE })
    expect(rejectSettled(false, null).state).toBe('error')
  })
})

describe('stagedShownState', () => {
  it('a superseded card loses its buttons; a decided one keeps its outcome', () => {
    expect(stagedShownState('pending', false)).toBe('replaced')
    expect(stagedShownState('error', false)).toBe('replaced')
    expect(stagedShownState('approved', false)).toBe('approved')
    expect(stagedShownState('pending', true)).toBe('pending')
  })
})

describe('the surfaces that used to drop it now render it', () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
  it('StagedActionCard reuses ActionApprovalCard and routes every tap through stagedTap', () => {
    const src = read('src/components/aria/StagedActionCard.tsx')
    expect(src).toContain("from '@/components/ask-aria-ax/ActionApprovalCard'")
    expect(src).toContain('stagedTap(t,')
    expect(src).toContain('<ActionApprovalCard')
  })
  for (const f of ['src/components/AriaFloatingPanel.tsx', 'src/app/pos/ask/page.tsx']) {
    it(f, () => {
      const src = read(f)
      expect(src).toContain('proposalFrom(data.action)')
      expect(src).toContain('<StagedActionCard')
    })
  }
})
