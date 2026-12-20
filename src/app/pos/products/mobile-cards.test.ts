import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import path from 'path'

// FIX-ROUND-3B Phase 2 — on a phone the products table renders as labelled cards (`m-table-cards`
// in globals.css prints each cell's data-label). A column added without a data-label would show an
// unlabelled value on a phone, so every header must have a matching labelled cell, in order.
//
// MUTATION CHECK: delete `data-label="Cost"` from page.tsx — "every column header has a labelled
// cell" goes red. Remove `m-table-cards` from the wrapper — "the table opts into phone cards" goes red.

const page = readFileSync(path.join(__dirname, 'page.tsx'), 'utf8')
const css = readFileSync(path.join(__dirname, '../../globals.css'), 'utf8')

describe('/pos/products phone card layout', () => {
  it('the table opts into phone cards and keeps select-all reachable', () => {
    expect(page).toMatch(/className="m-table-scroll m-table-cards"/)
    expect(page).toMatch(/<th className="m-keep"[^>]*>\s*<input type="checkbox" checked=\{allSelected\}/)
  })

  it('every column header has a labelled cell, in the same order', () => {
    const headers = page.match(/\{\[('[^']+'(?:,\s*'[^']+')*)\]\.map\(h =>/)?.[1]
    expect(headers).toBeTruthy()
    const cols = headers!.split(',').map(h => h.trim().replace(/'/g, ''))
    const labels = [...page.matchAll(/<td data-label="([^"]+)"/g)].map(m => m[1])
    expect(labels).toEqual(cols)
  })

  it('the helper exists inside the phone media block and prints the label', () => {
    const phone = css.slice(css.indexOf('@media (max-width: 640px)', css.indexOf('FIX-MOBILE-2 (20 Dec 2026)')))
    expect(phone).toContain('.m-table-cards > table > tbody > tr > td[data-label]::before')
    expect(phone).toContain('content: attr(data-label)')
  })
})
