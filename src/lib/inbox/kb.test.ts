import { describe, it, expect } from 'vitest'
import { searchEntries, tokens, stem } from './kb'

// INBOX-1 P5 — lexical retrieval over the owner's knowledge base.

const KB = [
  { id: 'a', title: 'Catering delivery', body: 'We deliver catering platters within 10km of the café, minimum 20 people, 48 hours notice.' },
  { id: 'b', title: 'Parking', body: 'Free two-hour parking behind the building on Smith St.' },
  { id: 'c', title: 'Refunds', body: 'Refunds for online orders go back to the original card within 5 business days.' },
]

describe('knowledge base search', () => {
  it('finds the right answer by meaning-bearing words, with simple stemming', () => {
    expect(searchEntries(KB, 'Do you deliver platters for a party of 30?')[0].id).toBe('a')
    expect(searchEntries(KB, 'where can I park?')[0]?.id).toBe('b')
    expect(stem('platters')).toBe('platter')
  })
  it('a title match outranks a body-only match', () => {
    const r = searchEntries([{ id: 'x', title: 'Opening', body: 'refunds are handled by the manager' }, { id: 'y', title: 'Refunds', body: 'see the policy' }], 'refunds')
    expect(r[0].id).toBe('y')
  })
  it('nothing relevant → nothing (stop-words alone never match)', () => {
    expect(searchEntries(KB, 'what is the')).toEqual([])
    expect(searchEntries(KB, 'wifi password')).toEqual([])
    expect(tokens('What is THE')).toEqual([])
  })
})
