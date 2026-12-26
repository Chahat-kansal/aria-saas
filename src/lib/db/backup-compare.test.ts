import { describe, it, expect } from 'vitest'
import { compare, read } from '../../../scripts/backup/compare.mjs'

const m = (o: Record<string, number>) => new Map(Object.entries(o))
describe('backup restore check', () => {
  it('reads names and counts', () => expect([...read('public.a 3\nauth.users 15\n')]).toEqual([['public.a', 3], ['auth.users', 15]]))
  it('a table that grew while it was copied is fine; a short, extra or missing one is not', () => {
    expect(compare(m({ a: 3 }), m({ a: 5 }), m({ a: 4 }))).toEqual([])
    expect(compare(m({ a: 3 }), m({ a: 3 }), m({ a: 2 }))).toEqual(['a: 2 in the copy, 3 live'])
    expect(compare(m({ a: 3 }), m({ a: 3 }), m({}))).toEqual(['a: missing from the copy'])
  })
  it('nothing counted is a fault, never a pass', () => expect(compare(m({}), m({}), m({}))).toHaveLength(1))
})
