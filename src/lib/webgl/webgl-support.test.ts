import { describe, it, expect } from 'vitest'
import { canUseWebGL } from './webgl-support'

const doc = (ctx: (k: string) => unknown) => ({ createElement: () => ({ getContext: ctx }) })

describe('canUseWebGL', () => {
  it('true when webgl2 or webgl is available', () => {
    expect(canUseWebGL(doc(k => (k === 'webgl2' ? {} : null)))).toBe(true)
    expect(canUseWebGL(doc(k => (k === 'webgl' ? {} : null)))).toBe(true)
  })
  it('false when no context can be created (the 19 Dec crash case)', () => {
    expect(canUseWebGL(doc(() => null))).toBe(false)
  })
  it('false when getContext throws, and on the server', () => {
    expect(canUseWebGL(doc(() => { throw new Error('blocked') }))).toBe(false)
    expect(canUseWebGL(undefined)).toBe(false)
  })
})
