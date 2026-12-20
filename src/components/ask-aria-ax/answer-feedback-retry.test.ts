import { describe, it, expect, vi, beforeEach } from 'vitest'
import { build } from 'esbuild'
import path from 'path'

/**
 * FEEDBACK-LEARN-1 P2 + P4 — the rendered controls, clicked for real (jsdom; components compiled with
 * esbuild because this repo's vitest does not parse .tsx — same approach as roster-grid-empty.test.ts).
 *   AnswerFeedback: on the LATEST answer a 👎 says "Got it — I’ll correct that" and offers one-tap
 *   "Try again with this in mind", which saves the reason FIRST and then re-runs; on an older answer
 *   the note stays "fix list" and there is no retry button.
 *   RuleSuggestions: shows the proposal question; "Make it a rule" POSTs confirm with the owner's words.
 * MUTATION CHECKS: call onRetry before saving → "saves first" goes red; show the retry on every answer
 * → "older answer" goes red.
 */
async function load(file: string) {
  const out = await build({
    entryPoints: [path.resolve(__dirname, file)], bundle: true, write: false, format: 'cjs',
    platform: 'node', jsx: 'automatic', external: ['react', 'react-dom', 'react/jsx-runtime', 'next', 'next/*'],
    alias: { '@': path.resolve(__dirname, '../..') }, logLevel: 'silent',
  })
  const { createRequire } = await import('module')
  const req = createRequire(path.resolve(__dirname, '../../../package.json'))
  const mod = { exports: {} as Record<string, unknown> }
  new Function('require', 'module', 'exports', out.outputFiles[0]!.text)(req, mod, mod.exports)
  return (mod.exports.default ?? mod.exports) as (p: Record<string, unknown>) => import('react').ReactElement
}
;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// esbuild refuses to run under vitest's jsdom environment (its TextEncoder invariant), so the DOM is a
// jsdom instance installed AFTER the components are compiled — and kept per file.
const built = new Map<string, Awaited<ReturnType<typeof load>>>()
async function component(file: string) {
  if (!built.has(file)) built.set(file, await load(file))
  if (!(globalThis as { document?: unknown }).document) {
    const { JSDOM } = await import('jsdom')
    const dom = new JSDOM('<!doctype html><html><body></body></html>')
    const g = globalThis as Record<string, unknown>
    for (const k of ['window', 'document', 'HTMLElement', 'HTMLTextAreaElement', 'HTMLButtonElement', 'Event', 'Node', 'MutationObserver']) g[k] = (dom.window as unknown as Record<string, unknown>)[k] ?? (k === 'window' ? dom.window : undefined)
    if (!('navigator' in globalThis)) g.navigator = dom.window.navigator
  }
  return built.get(file)!
}

async function mount(el: import('react').ReactElement) {
  const { createRoot } = await import('react-dom/client')
  const { act } = await import('react-dom/test-utils')
  const div = document.createElement('div')
  document.body.appendChild(div)
  const root = createRoot(div)
  await act(async () => { root.render(el) })
  return { div, act, unmount: () => act(async () => root.unmount()) }
}
const btn = (div: HTMLElement, text: string) => Array.from(div.querySelectorAll('button')).find(b => b.textContent?.includes(text)) as HTMLButtonElement | undefined

const calls: Array<{ url: string; body: Record<string, unknown> | null }> = []
let order: string[] = []
beforeEach(() => {
  calls.length = 0; order = []; if ((globalThis as { document?: Document }).document) document.body.innerHTML = ''
  globalThis.fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : null
    calls.push({ url, body }); order.push('fetch:' + (body?.rating ?? body?.action ?? 'get'))
    if (String(url).startsWith('/api/aria/memory/proposals') && !init?.method) {
      return new Response(JSON.stringify({ proposals: [{ id: 'p1', topic_label: 'takings', rule: 'Always say if takings include GST.', evidence_count: 3, question: 'q' }] }), { status: 200 })
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 })
  }) as unknown as typeof fetch
})

describe('AnswerFeedback — 👎 on the latest answer', () => {
  it('says "Got it — I’ll correct that" and one tap saves the reason, then re-runs', async () => {
    const AnswerFeedback = await component('AnswerFeedback.tsx')
    const { createElement } = await import('react')
    const onRetry = vi.fn(() => { order.push('retry') })
    const { div, act } = await mount(createElement(AnswerFeedback, { conversationId: 'c1', messageTs: '2026-12-20T01:05:00.000Z', onRetry }))
    expect(btn(div, 'Try again')).toBeUndefined()
    await act(async () => { btn(div, '👎')!.click() })
    expect(div.textContent).toContain('Got it — I’ll correct that.')
    await act(async () => { btn(div, 'A number is wrong')!.click() })
    await act(async () => { btn(div, 'Try again with this in mind')!.click() })
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(order).toEqual(['fetch:down', 'fetch:down', 'retry'])          // the reason is saved BEFORE the re-run
    expect(calls[1]!.body).toMatchObject({ rating: 'down', reason_code: 'wrong_number' })
    const r = btn(div, 'Try again with this in mind')
    expect(r === undefined || r.className.includes('ax-fb-retry')).toBe(true)
  })
  it('on an older answer: the honest fix-list note, and no retry button', async () => {
    const AnswerFeedback = await component('AnswerFeedback.tsx')
    const { createElement } = await import('react')
    const { div, act } = await mount(createElement(AnswerFeedback, { conversationId: 'c1', messageTs: '2026-12-20T01:05:00.000Z' }))
    await act(async () => { btn(div, '👎')!.click() })
    await act(async () => { btn(div, 'Send')!.click() })
    expect(div.textContent).toContain('this goes on Aria’s fix list')
    expect(div.textContent).not.toContain('I’ll correct that')
    expect(btn(div, 'Try again with this in mind')).toBeUndefined()
  })
  it('👍 never shows the retry', async () => {
    const AnswerFeedback = await component('AnswerFeedback.tsx')
    const { createElement } = await import('react')
    const { div, act } = await mount(createElement(AnswerFeedback, { conversationId: 'c1', messageTs: '2026-12-20T01:05:00.000Z', onRetry: () => {} }))
    await act(async () => { btn(div, '👍')!.click() })
    expect(btn(div, 'Try again with this in mind')).toBeUndefined()
  })
})

describe('RuleSuggestions — the owner decides', () => {
  it('shows the measured question and rule; "Change wording" then "Make it a rule" confirms with the owner’s words', async () => {
    const RuleSuggestions = await component('../aria/RuleSuggestions.tsx')
    const { createElement } = await import('react')
    const onDecided = vi.fn()
    const { div, act } = await mount(createElement(RuleSuggestions, { onDecided }))
    await act(async () => { await Promise.resolve() })
    expect(div.textContent).toContain('You’ve marked 3 answers about takings wrong. Make this a house rule?')
    expect(div.textContent).toContain('“Always say if takings include GST.”')
    await act(async () => { btn(div, 'Change wording')!.click() })
    const ta = div.querySelector('textarea')!
    const { fireEvent } = { fireEvent: (el: HTMLTextAreaElement, v: string) => { const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!; setter.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) } }
    await act(async () => { fireEvent(ta, 'Always say whether takings include GST, and the dates.') })
    await act(async () => { btn(div, 'Make it a rule')!.click() })
    const post = calls.find(c => c.body?.action === 'confirm')!
    expect(post.body).toEqual({ id: 'p1', action: 'confirm', content: 'Always say whether takings include GST, and the dates.' })
    expect(onDecided).toHaveBeenCalled()
    expect(div.textContent).toContain('Aria follows this from your next question')
  })
  it('"Not now" dismisses; an unreadable list says so on the memory page', async () => {
    const RuleSuggestions = await component('../aria/RuleSuggestions.tsx')
    const { createElement } = await import('react')
    const { div, act } = await mount(createElement(RuleSuggestions, {}))
    await act(async () => { await Promise.resolve() })
    await act(async () => { btn(div, 'Not now')!.click() })
    expect(calls.find(c => c.body?.action === 'dismiss')!.body).toEqual({ id: 'p1', action: 'dismiss' })
    globalThis.fetch = vi.fn(async () => new Response('{}', { status: 500 })) as unknown as typeof fetch
    const m2 = await mount(createElement(RuleSuggestions, {}))
    await m2.act(async () => { await Promise.resolve() })
    expect(m2.div.textContent).toContain('could not be read')
  })
})

describe('the Ask surface wires the retry to the LATEST answer only, through the regenerate path', () => {
  it('onRetry is passed only for the last turn and calls regenerateAt', async () => {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync(path.resolve(__dirname, 'AskAriaTransition.tsx'), 'utf8')
    expect(src).toMatch(/onRetry=\{i === turns\.length - 1 && i > 0 && turns\[i - 1\]\?\.role === 'user' \? \(\) => regenerateAt\(i\) : undefined\}/)
    expect(src).toMatch(/\{!privateMode && <RuleSuggestions compact max=\{1\}/)
  })
})
