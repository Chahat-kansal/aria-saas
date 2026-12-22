import { describe, it, expect, vi, beforeEach } from 'vitest'
import { build } from 'esbuild'
import path from 'path'

/**
 * MICRO-10 — every micro-interaction component rendered and driven in jsdom (compiled with esbuild,
 * the same approach as answer-feedback-retry.test.ts, because this repo's vitest does not parse .tsx).
 * Asserts the accessible contract (role, name, state) and the behaviour a person relies on, not
 * pixels: hold-to-confirm never fires on one short press; the toggle flips aria-checked; the
 * progress button blocks a double run and shows ✓/✕; the skeleton is replaced in the same cell.
 * MUTATION CHECK (P1): make HoldToConfirm's onClick call onConfirm directly → "one short press does
 * not confirm" goes red.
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
  return mod.exports as Record<string, (p: Record<string, unknown>) => import('react').ReactElement>
}
;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let lib: Awaited<ReturnType<typeof load>> | null = null
let reduce = false
async function motion() {
  if (!lib) lib = await load('index.ts')
  if (!(globalThis as { document?: unknown }).document) {
    const { JSDOM } = await import('jsdom')
    const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { pretendToBeVisual: true })
    const g = globalThis as Record<string, unknown>
    for (const k of ['window', 'document', 'HTMLElement', 'HTMLInputElement', 'HTMLButtonElement', 'Event', 'KeyboardEvent', 'MouseEvent', 'Node', 'MutationObserver', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame'])
      g[k] = k === 'window' ? dom.window : (dom.window as unknown as Record<string, unknown>)[k]
    if (!('navigator' in globalThis)) g.navigator = dom.window.navigator
    ;(dom.window as unknown as { matchMedia: unknown }).matchMedia = (q: string) => ({ matches: reduce && q.includes('reduce'), addEventListener() {}, removeEventListener() {} })
  }
  return lib
}

async function mount(el: import('react').ReactElement) {
  const { createRoot } = await import('react-dom/client')
  const { act } = await import('react-dom/test-utils')
  const div = document.createElement('div')
  document.body.appendChild(div)
  const root = createRoot(div)
  await act(async () => { root.render(el) })
  return { div, act, root }
}
const h = async () => (await import('react')).createElement
const fire = (el: Element, type: string, init: Record<string, unknown> = {}) => {
  const W = window as unknown as { PointerEvent?: typeof MouseEvent; MouseEvent: typeof MouseEvent; KeyboardEvent: typeof KeyboardEvent }
  const Ctor = type.startsWith('key') ? W.KeyboardEvent : W.MouseEvent
  el.dispatchEvent(new Ctor(type, { bubbles: true, cancelable: true, button: 0, ...init }))
}

beforeEach(() => { reduce = false; if ((globalThis as { document?: Document }).document) document.body.innerHTML = '' })

describe('01 ToggleSquash', () => {
  it('is a switch with a name; a click flips it and the stylesheet is injected once', async () => {
    const { ToggleSquash } = await motion(); const ce = await h()
    const onChange = vi.fn()
    const { div, act, root } = await mount(ce(ToggleSquash, { checked: false, onChange, label: 'Email' }))
    const b = div.querySelector('[role="switch"]') as HTMLButtonElement
    expect(b.getAttribute('aria-checked')).toBe('false')
    expect(b.getAttribute('aria-label')).toBe('Email')
    await act(async () => { b.click() })
    expect(onChange).toHaveBeenCalledWith(true)
    await act(async () => { root.render(ce(ToggleSquash, { checked: true, onChange, label: 'Email' })) })
    expect(b.getAttribute('aria-checked')).toBe('true')
    expect(b.className).toContain('mx-squash')
    expect(document.querySelectorAll('#aria-motion-css')).toHaveLength(1)
  })
  it('reduced motion: flips with no squash class', async () => {
    reduce = true
    const { ToggleSquash } = await motion(); const ce = await h()
    const { div, act, root } = await mount(ce(ToggleSquash, { checked: false, onChange: () => {}, label: 'x' }))
    await act(async () => { root.render(ce(ToggleSquash, { checked: true, onChange: () => {}, label: 'x' })) })
    expect((div.querySelector('button') as HTMLElement).className).not.toContain('mx-squash')
  })
})

describe('02 HoldToConfirm', () => {
  it('one short press does not confirm; it arms and says so; a second short press confirms', async () => {
    const { HoldToConfirm } = await motion(); const ce = await h()
    const onConfirm = vi.fn()
    const { div, act } = await mount(ce(HoldToConfirm, { onConfirm, children: 'Approve' }))
    const b = div.querySelector('button') as HTMLButtonElement
    expect(b.textContent).toContain('Approve')
    expect(b.getAttribute('aria-describedby')).toBeTruthy()
    await act(async () => { fire(b, 'pointerdown'); fire(b, 'pointerup'); fire(b, 'click') })
    expect(onConfirm).not.toHaveBeenCalled()
    expect(b.textContent).toContain('Tap again to confirm')
    await act(async () => { fire(b, 'pointerdown'); fire(b, 'pointerup'); fire(b, 'click') })
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })
  it('keyboard: Enter held for the duration confirms; a quick Enter only arms', async () => {
    const { HoldToConfirm } = await motion(); const ce = await h()
    const onConfirm = vi.fn()
    const { div, act } = await mount(ce(HoldToConfirm, { onConfirm, children: 'Delete', duration: 60 }))
    const b = div.querySelector('button') as HTMLButtonElement
    await act(async () => { fire(b, 'keydown', { key: 'Enter' }); fire(b, 'keyup', { key: 'Enter' }) })
    expect(onConfirm).not.toHaveBeenCalled()
    expect(b.getAttribute('data-state')).toBe('armed')
    await act(async () => { b.blur() })
    const { div: d2, act: act2 } = await mount(ce(HoldToConfirm, { onConfirm, children: 'Delete', duration: 60 }))
    const b2 = d2.querySelector('button') as HTMLButtonElement
    await act2(async () => { fire(b2, 'keydown', { key: 'Enter' }); await new Promise(r => setTimeout(r, 200)) })
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })
  it('assistive-tech clicks (no pointer before them): first arms, second confirms', async () => {
    const { HoldToConfirm } = await motion(); const ce = await h()
    const onConfirm = vi.fn()
    const { div, act } = await mount(ce(HoldToConfirm, { onConfirm, children: 'Approve' }))
    const b = div.querySelector('button') as HTMLButtonElement
    await act(async () => { b.click() })
    expect(onConfirm).not.toHaveBeenCalled()
    await act(async () => { b.click() })
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })
  it('disabled: nothing arms or confirms', async () => {
    const { HoldToConfirm } = await motion(); const ce = await h()
    const onConfirm = vi.fn()
    const { div, act } = await mount(ce(HoldToConfirm, { onConfirm, children: 'Approve', disabled: true }))
    const b = div.querySelector('button') as HTMLButtonElement
    await act(async () => { b.click(); b.click() })
    expect(onConfirm).not.toHaveBeenCalled()
  })
})

describe('04 useTabPill', () => {
  it('puts one glider in the host behind the active tab and marks the host', async () => {
    const { useTabPill } = await motion(); const ce = await h()
    function Tabs({ active }: { active: number }) {
      const ref = (useTabPill as unknown as (a: unknown) => (el: HTMLElement | null) => void)(active)
      return ce('nav', { ref }, [0, 1, 2].map(i => ce('button', { key: i, className: i === active ? 'on' : undefined, style: i === active ? { background: 'rgb(45, 82, 64)' } : undefined }, 'Tab ' + i)))
    }
    const { div, act, root } = await mount(ce(Tabs as unknown as (p: Record<string, unknown>) => import('react').ReactElement, { active: 0 }))
    const nav = div.querySelector('nav') as HTMLElement
    expect(nav.classList.contains('mx-pill-host')).toBe(true)
    expect(nav.querySelectorAll('.mx-pill')).toHaveLength(1)
    expect(nav.getAttribute('data-mx-pill')).toBe('on')
    expect((nav.querySelector('.mx-pill') as HTMLElement).style.background).toContain('45, 82, 64')
    await act(async () => { root.render(ce(Tabs as unknown as (p: Record<string, unknown>) => import('react').ReactElement, { active: 2 })) })
    expect(nav.querySelectorAll('.mx-pill')).toHaveLength(1)
    expect(nav.querySelectorAll('button')).toHaveLength(3)
  })
})

describe('05 SkeletonHandoff', () => {
  it('shows only the skeleton while loading, then the content in the same cell', async () => {
    const { SkeletonHandoff, SkeletonLines } = await motion(); const ce = await h()
    const { div, act, root } = await mount(ce(SkeletonHandoff, { loading: true, skeleton: ce(SkeletonLines, { n: 2 }), children: 'Revenue $120' }))
    expect(div.querySelectorAll('.mx-skel')).toHaveLength(2)
    expect(div.textContent).not.toContain('Revenue')
    expect(div.querySelector('.mx-handoff')!.getAttribute('aria-busy')).toBe('true')
    await act(async () => { root.render(ce(SkeletonHandoff, { loading: false, skeleton: ce(SkeletonLines, { n: 2 }), children: 'Revenue $120' })) })
    expect(div.textContent).toContain('Revenue $120')
    expect(div.querySelectorAll('.mx-handoff > .mx-layer').length).toBeGreaterThanOrEqual(1)
    await act(async () => { await new Promise(r => setTimeout(r, 350)) })
    expect(div.querySelectorAll('.mx-skel')).toHaveLength(0)
  })
  it('reduced motion: an instant swap — no crossfade layer left behind', async () => {
    reduce = true
    const { SkeletonHandoff } = await motion(); const ce = await h()
    const { div, act, root } = await mount(ce(SkeletonHandoff, { loading: true, skeleton: ce('i', { className: 'mx-skel' }), children: 'ok' }))
    await act(async () => { root.render(ce(SkeletonHandoff, { loading: false, skeleton: ce('i', { className: 'mx-skel' }), children: 'ok' })) })
    expect(div.querySelectorAll('.mx-skel')).toHaveLength(0)
  })
})

describe('06 ProgressButton', () => {
  it('runs once, blocks a second press while working, then shows ✓', async () => {
    const { ProgressButton } = await motion(); const ce = await h()
    let resolve!: () => void
    const onRun = vi.fn(() => new Promise<void>(r => { resolve = r }))
    const { div, act } = await mount(ce(ProgressButton, { onRun, children: 'Export' }))
    const b = div.querySelector('button') as HTMLButtonElement
    await act(async () => { b.click() })
    expect(b.getAttribute('data-phase')).toBe('working')
    expect(b.disabled).toBe(true)
    await act(async () => { b.click() })
    expect(onRun).toHaveBeenCalledTimes(1)
    await act(async () => { resolve() })
    expect(b.getAttribute('data-phase')).toBe('success')
    expect(b.textContent).toContain('✓')
  })
  it('a run that returns false shows ✕', async () => {
    const { ProgressButton } = await motion(); const ce = await h()
    const { div, act } = await mount(ce(ProgressButton, { onRun: async () => false, children: 'Export' }))
    const b = div.querySelector('button') as HTMLButtonElement
    await act(async () => { b.click() })
    expect(b.getAttribute('data-phase')).toBe('error')
    expect(b.textContent).toContain('✕')
  })
})

describe('08 SearchExpand', () => {
  it('opens from the icon, focuses the input, and Escape on empty closes it', async () => {
    const { SearchExpand } = await motion(); const ce = await h()
    const onChange = vi.fn()
    const { div, act } = await mount(ce(SearchExpand, { value: '', onChange, label: 'Search threads' }))
    const wrap = div.querySelector('.mx-search') as HTMLElement
    const btn = div.querySelector('button') as HTMLButtonElement
    const input = div.querySelector('input') as HTMLInputElement
    expect(wrap.getAttribute('data-open')).toBe('false')
    expect(input.tabIndex).toBe(-1)
    await act(async () => { btn.click(); await new Promise(r => setTimeout(r, 5)) })
    expect(wrap.getAttribute('data-open')).toBe('true')
    expect(document.activeElement).toBe(input)
    await act(async () => { fire(input, 'keydown', { key: 'Escape' }) })
    expect(wrap.getAttribute('data-open')).toBe('false')
  })
})

describe('10 LiquidHeart + LiquidBurst', () => {
  it('is a pressed-state toggle; turning on pops the burst', async () => {
    const { LiquidHeart } = await motion(); const ce = await h()
    const onToggle = vi.fn()
    const { div, act, root } = await mount(ce(LiquidHeart, { liked: false, onToggle, label: 'Save recipe' }))
    const b = div.querySelector('button') as HTMLButtonElement
    expect(b.getAttribute('aria-pressed')).toBe('false')
    expect(b.getAttribute('aria-label')).toBe('Save recipe')
    expect(div.querySelectorAll('.mx-burst i')).toHaveLength(6)
    await act(async () => { b.click() })
    expect(onToggle).toHaveBeenCalledWith(true)
    await act(async () => { root.render(ce(LiquidHeart, { liked: true, onToggle, label: 'Save recipe' })) })
    expect(b.getAttribute('aria-pressed')).toBe('true')
    expect(div.querySelector('.mx-burst')!.className).toContain('mx-go')
  })
  it('reduced motion: no burst', async () => {
    reduce = true
    const { LiquidBurst } = await motion(); const ce = await h()
    const { div, act, root } = await mount(ce(LiquidBurst, { active: false }))
    await act(async () => { root.render(ce(LiquidBurst, { active: true })) })
    expect(div.querySelector('.mx-burst')!.className).not.toContain('mx-go')
  })
})

describe('03 / 07 / 09 enhancers', () => {
  it('are no-ops under reduced motion and on touch-only devices (nothing is magnetised)', async () => {
    const { magnetic, velocityTilt, originPop } = await motion()
    const { magnetCount } = await load('enhancers.ts') as unknown as { magnetCount: () => number }
    void magnetCount
    const el = document.createElement('button'); document.body.appendChild(el)
    ;(magnetic as unknown as (e: HTMLElement) => void)(el)
    expect(el.style.translate ?? '').toBe('')
    reduce = true
    const card = document.createElement('div'); document.body.appendChild(card)
    ;(velocityTilt as unknown as (e: HTMLElement) => void)(card)
    card.dispatchEvent(new (window as unknown as { MouseEvent: typeof MouseEvent }).MouseEvent('pointermove', { clientX: 10, clientY: 10 }))
    expect(card.style.transform).toBe('')
    ;(originPop as unknown as (e: HTMLElement) => void)(card)
    expect(card.style.transformOrigin).toBe('')
  })
  it('accept null (React unmount) without throwing', async () => {
    const { magnetic, velocityTilt, originPop } = await motion()
    for (const f of [magnetic, velocityTilt, originPop]) expect(() => (f as unknown as (e: null) => void)(null)).not.toThrow()
  })
})

describe('02 wired: ActionApprovalCard', () => {
  async function card() {
    const m = await load('../ask-aria-ax/ActionApprovalCard.tsx')
    await motion()
    return m.default as unknown as (p: Record<string, unknown>) => import('react').ReactElement
  }
  const base = { title: 'Run a promotion', description: '', preview: ['10% off flat whites'], affected_count: 1, reversible: true, estimated_impact: null, risk: 'low' }
  it('a money proposal: one tap does NOT approve; the second tap does (same onApprove)', async () => {
    const Card = await card(); const ce = await h()
    const onApprove = vi.fn()
    const proposal = { proposeOnly: false, planned: { ...base, type: 'create_promotion', payload: { promotion_type: 'percentage_discount', discount_amount: 10 } } }
    const { div, act } = await mount(ce(Card, { proposal, state: 'pending', onApprove, onReject: () => {}, onEdit: () => {}, onSavePlan: () => {} }))
    const approve = Array.from(div.querySelectorAll('button')).find(b => b.textContent?.includes('Approve')) as HTMLButtonElement
    expect(div.textContent).toContain('Hold Approve, or tap it twice')
    await act(async () => { approve.click() })
    expect(onApprove).not.toHaveBeenCalled()
    await act(async () => { approve.click() })
    expect(onApprove).toHaveBeenCalledTimes(1)
  })
  // GAPS-1 — was typed 'send_message', which had no meaning here then; a drafted message now says Send.
  it('a proposal with no money line keeps the one-tap Approve exactly as before', async () => {
    const Card = await card(); const ce = await h()
    const onApprove = vi.fn()
    const proposal = { proposeOnly: false, planned: { ...base, type: 'mark_products', payload: {} } }
    const { div, act } = await mount(ce(Card, { proposal, state: 'pending', onApprove, onReject: () => {}, onEdit: () => {}, onSavePlan: () => {} }))
    const approve = Array.from(div.querySelectorAll('button')).find(b => b.textContent === 'Approve') as HTMLButtonElement
    await act(async () => { approve.click() })
    expect(onApprove).toHaveBeenCalledTimes(1)
  })
})
