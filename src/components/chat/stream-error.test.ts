import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { streamErrorMessage } from './stream-error'

// LIVE-REPAIR-4 — ChatWindow must surface a stream `{ error }` event (it ignored it).
// MUTATION CHECK: make streamErrorMessage return null, or delete the `toast.error(streamError)` line in
// ChatWindow.tsx, and this suite goes red.
// LIMIT, stated honestly: the wiring test reads ChatWindow's source — it proves the call is present in
// the SSE loop, not that a toast renders in a browser (no component-test harness in this repo).

describe('streamErrorMessage', () => {
  it('returns the server message from an error event', () => {
    expect(streamErrorMessage({ error: 'Reply not saved: boom' })).toBe('Reply not saved: boom')
  })
  it('ignores events without an error', () => {
    expect(streamErrorMessage({ text: 'hi' })).toBeNull()
    expect(streamErrorMessage({ done: true, conversationId: 'c1' })).toBeNull()
    expect(streamErrorMessage({ error: '' })).toBeNull()
    expect(streamErrorMessage(null)).toBeNull()
  })
})

describe('ChatWindow wiring', () => {
  it('shows a stream error event through toast.error inside the SSE parse loop', () => {
    const src = readFileSync(join(__dirname, 'ChatWindow.tsx'), 'utf8')
    const loop = src.slice(src.indexOf("const data = JSON.parse(line.slice(6));"), src.indexOf('if (data.text) {'))
    expect(loop).toContain('const streamError = streamErrorMessage(data);')
    expect(loop).toContain('if (streamError) toast.error(streamError);')
  })
})
