import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// LIVE-REPAIR-5 B3 — /api/pos/products/generate-image reads name + businessId (400 otherwise);
// ProductEditPanel sent business_id/product_name/prompt. Static wiring check (not run in a browser).
// MUTATION CHECK: restore `{ business_id: businessId, product_name: form.name, prompt: aiPrompt }` → red.
describe('ProductEditPanel AI image sends the route’s shape', () => {
  it('sends name and businessId like ProductForm', () => {
    const src = readFileSync(join(__dirname, 'ProductEditPanel.tsx'), 'utf8')
    const fn = src.slice(src.indexOf('async function handleAiGenerate'), src.indexOf('// ── Modifier group linking'))
    expect(fn).toContain("name: form.name || 'Product'")
    expect(fn).toContain('businessId: businessId || undefined')
    expect(fn).not.toContain('product_name:')
  })
})
