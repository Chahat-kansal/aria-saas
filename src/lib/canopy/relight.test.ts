import { describe, expect, it } from 'vitest'
import { contrast, ground, isBrand, offLimits, outline, over, parse, writing, type C } from './relight'
const I = { accent: '#7245dc', ink: '#221b3a', base: '#f8f6fd' }, W: C = [255, 255, 255, 1], B: C = [10, 15, 12, 1], c = (s: string) => parse(s)!
const big = { area: 60000, small: false, wide: false }, page = { area: 900000, small: false, wide: true }, button = { area: 5000, small: true, wide: false, button: true }
describe('a dark page made light', () => {
  it('reads every way a browser writes a colour', () => { expect(parse('rgb(1, 2, 3)')).toEqual([1, 2, 3, 1]); expect(parse('rgba(1, 2, 3, 0.5)')).toEqual([1, 2, 3, .5]); expect(parse('#7245dc')).toEqual([114, 69, 220, 1]); expect(parse('transparent')).toBeNull() })
  it('the page becomes the look’s ground, and a card on it becomes white', () => { expect(ground(c('#0a0f0c'), W, W, page, I)).toEqual(c(I.base)); expect(ground(c('#1A2620'), c(I.base), B, big, I)).toEqual(W); expect(ground([255, 255, 255, .04], c(I.base), B, big, I)).toEqual(W) })
  it('Aria’s green and blue buttons take the look’s colour, with writing that can be read on it', () => { for (const g of ['#2D5240', '#7FB897', '#006AFF']) { const b = ground(c(g), W, B, button, I)!; expect(b).toEqual(c(I.accent)); for (const t of ['#0a0f0c', '#9AD0B2', '#ffffff']) expect(contrast(writing(c(t), b, I) ?? c(t), b)).toBeGreaterThan(4.5) } })
  it('a tick, a warning and a red mark keep their meaning', () => { for (const x of ['#22c55e', '#f59e0b', '#ef4444']) { expect(isBrand(c(x))).toBe(false); expect(ground(c(x), W, B, button, I)).toBeNull() } })
  it('everything written is readable on white, whatever colour it was', () => { for (const x of ['#E8EDE7', '#A8B5A8', '#FFD700', '#60a5fa', '#7FB897', '#22c55e', '#f59e0b']) { const t = writing(c(x), W, I) ?? c(x); expect(contrast(t, W), x).toBeGreaterThan(4.4) } for (const a of [.3, .5, .55]) expect(contrast(writing([255, 255, 255, a], W, I)!, W)).toBeGreaterThan(4.4) })
  it('a page that was already light is left as it is', () => { expect(ground(W, W, W, big, I)).toBeNull(); expect(writing(c('#1A1A1A'), W, I)).toBeNull(); expect(outline(c('#EBEBEB'), I)).toBeNull(); expect(over([0, 0, 0, .5], W)[0]).toBe(127.5) })
  it('never runs on the Till or a screen that faces customers', () => { expect(offLimits('/pos/terminal')).toBe(true); expect(offLimits('/pos/customer-display')).toBe(true); expect(offLimits('/pos/orders')).toBe(false); expect(offLimits('/dashboard/bookings')).toBe(false) })
})
