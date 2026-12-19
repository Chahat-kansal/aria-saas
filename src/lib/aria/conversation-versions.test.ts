import { describe, it, expect } from 'vitest'
import {
  supersedeLastAssistant, supersedeFrom, renderPath, renderPathWithVersions, earlierVersions,
  type ThreadMessage,
} from './conversation-branch'

/**
 * PARITY-2A PHASE 3 — the ‹ 1/2 › switcher survives a reopen. Built with the SAME supersede
 * functions upsertConversation uses, so the shapes are the stored ones, not a model of them.
 */
const u = (content: string, extra: Partial<ThreadMessage> = {}): ThreadMessage => ({ role: 'user', content, ...extra })
const a = (content: string, extra: Partial<ThreadMessage> = {}): ThreadMessage => ({ role: 'assistant', content, ...extra })

describe('PARITY-2A P3 · earlierVersions', () => {
  it('a regenerated last answer carries the first one, with its chips', () => {
    let msgs: ThreadMessage[] = [u('how are sales'), a('first', { followups: ['x'] })]
    msgs = supersedeLastAssistant(msgs, 'a:2').messages
    msgs = [...msgs, a('second', { id: 'a:2' })]
    const view = renderPathWithVersions(msgs)
    expect(view.map(m => m.content)).toEqual(['how are sales', 'second'])
    const v = view[1]!.earlier_versions as Array<{ content: string; followups: unknown; tail: unknown[] }>
    expect(v).toHaveLength(1)
    expect(v[0]!.content).toBe('first')
    expect(v[0]!.followups).toEqual(['x'])
    expect(v[0]!.tail).toEqual([])
  })

  it('three generations come back oldest first', () => {
    let msgs: ThreadMessage[] = [u('q'), a('one')]
    msgs = [...supersedeLastAssistant(msgs, 'a:2').messages, a('two', { id: 'a:2' })]
    msgs = [...supersedeLastAssistant(msgs, 'a:3').messages, a('three', { id: 'a:3' })]
    expect(earlierVersions(msgs, msgs.length - 1).map(v => v.content)).toEqual(['one', 'two'])
  })

  it('a MID-thread regenerate keeps the old answer AND what followed it', () => {
    let msgs: ThreadMessage[] = [u('q1'), a('old answer'), u('q2'), a('a2')]
    msgs = supersedeFrom(msgs, 0, 'a:9').messages
    msgs = [...msgs, u('q1', { id: 'u:9' }), a('new answer', { id: 'a:9' })]
    const v = earlierVersions(msgs, msgs.length - 1)
    expect(v).toHaveLength(1)
    expect(v[0]!.content).toBe('old answer')
    expect(v[0]!.tail).toEqual([{ role: 'user', content: 'q2' }, { role: 'assistant', content: 'a2' }])
  })

  it('an EDIT that changed the question is not another version of this answer', () => {
    let msgs: ThreadMessage[] = [u('sales today'), a('$22.50')]
    msgs = supersedeFrom(msgs, 0, 'a:9').messages
    msgs = [...msgs, u('sales this week', { id: 'u:9' }), a('$310', { id: 'a:9' })]
    expect(earlierVersions(msgs, msgs.length - 1)).toEqual([])
  })

  it('paging is unchanged: same live messages, same order, same count as renderPath', () => {
    let msgs: ThreadMessage[] = [u('q'), a('one'), u('q2'), a('x')]
    msgs = [...supersedeLastAssistant(msgs, 'a:2').messages, a('y', { id: 'a:2' })]
    expect(renderPathWithVersions(msgs).map(m => m.content)).toEqual(renderPath(msgs).map(m => m.content))
  })
})
