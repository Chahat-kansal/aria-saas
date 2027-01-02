/** M84-2 — a shop with no logo gets its initials, and an uploaded logo always wins. */
import { createElement as h } from 'react'
import { readdirSync, readFileSync } from 'fs'
import { renderToStaticMarkup as html } from 'react-dom/server'
import type * as Logo from '@/components/brand/ShopLogo'
import { createRequire } from 'module'
import path from 'path'
import { build } from 'esbuild'
import { beforeAll, describe, expect, it } from 'vitest'
import { initials, readableOn } from './brand'

// Compiled and drawn for real, the way roster-grid-malformed.test.ts does.
let ShopLogo: typeof Logo.ShopLogo, ShopMark: typeof Logo.ShopMark
beforeAll(async () => {
  const out = await build({ entryPoints: [path.resolve('src/components/brand/ShopLogo.tsx')], bundle: true, write: false, format: 'cjs', platform: 'node', jsx: 'automatic', external: ['react', 'react-dom', 'react/jsx-runtime'], alias: { '@': path.resolve('src') }, logLevel: 'silent' })
  const mod = { exports: {} as typeof Logo }
  new Function('require', 'module', 'exports', out.outputFiles[0].text)(createRequire(path.resolve('package.json')), mod, mod.exports)
  ShopLogo = mod.exports.ShopLogo; ShopMark = mod.exports.ShopMark
})

const lum = (h: string) => { const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }

describe('the initials', () => {
  it('are one or two letters a person would pick', () => {
    expect(['The Corner Store', 'Sip Café', 'Sip', 'Bread, Butter & Co', "Joe's", '7 Seeds', 'Ōtara Foods', 'The', '  ', '🍕', 'sip-cafe', null].map(initials)).toEqual(['CS', 'SC', 'S', 'BB', 'J', '7S', 'ŌF', 'T', '', '', 'SC', ''])
  })
  it('read on any shop colour: the tile on the page, and the letters on the tile', () => {
    for (let r = 0; r < 256; r += 15) for (let g = 0; g < 256; g += 15) for (let b = 0; b < 256; b += 15) {
      const c = '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0')).join('')
      if (contrast(c, readableOn(c)) < 4.5) throw new Error(c)
    }
    expect(html(h(ShopMark, { name: 'Sip Café', on: '#ffe600' }))).toMatch(/background:#000000;color:#ffffff/)
    expect(html(h(ShopMark, { name: 'Sip Café', on: '#123' }))).toMatch(/background:#ffffff;color:#000000/)
    expect(html(h(ShopMark, { name: 'Sip Café' }))).toMatch(/color:#ffffff/)
  })
})
describe('the logo', () => {
  it('wins over the initials; no logo draws them; no name draws nothing', () => {
    expect(html(h(ShopLogo, { src: 'https://x/l.png', name: 'Sip Café' }))).toMatch(/^<img(?!.*data-shop-mark)/)
    expect(html(h(ShopLogo, { src: null, name: 'Sip Café' }))).toMatch(/data-shop-mark.*>SC</)
    expect(html(h(ShopLogo, { src: null, name: '' }))).toBe('')
    expect(html(h(ShopLogo, { src: null, name: 'Sip', fallback: h('b', null, 'x') }))).toBe('<b>x</b>')
  })
  it('is drawn by the one component everywhere: no page makes its own first letter', () => {
    const look = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? look(d + '/' + e.name) : /\.tsx$/.test(e.name) ? [d + '/' + e.name] : []))
    // The invoice keeps an uploaded logo in its own shape. The receipt's black and white copy and the sign-up QR code are not tiles.
    const own = [...look('src/app'), ...look('src/components')].filter(f => !/app\/invoice\//.test(f) && /!\s*[\w.?]*logo(_url|Url)\s*&&|background:[^\n]*logo(_url|Url)[^\n]*url\(|logo(_url|Url)\s*(&&|\?)\s*\(?<img/.test(readFileSync(f, 'utf8')))
    expect(own).toEqual([])
  })
})
