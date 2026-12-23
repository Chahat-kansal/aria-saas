// @vitest-environment jsdom
/** POS-2 — the registered scanner works with what the till knows now, not what it knew when it started. */
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { useScanner } from './scanner'

it('a scan reaches the newest handler', async () => {
  const got: string[] = [], root = createRoot(document.createElement('div'))
  const settled = () => new Promise(r => setTimeout(r, 30))
  const Till = ({ products }: { products: string }) => { useScanner(c => got.push(products + ':' + c), { maxGapMs: 50 }, true); return null }
  const scan = () => [...'12345', 'Enter'].forEach(key => window.dispatchEvent(new KeyboardEvent('keydown', { key })))
  root.render(createElement(Till, { products: 'none' })); await settled(); scan()
  root.render(createElement(Till, { products: 'all' })); await settled(); scan()
  root.unmount(); await settled(); scan()
  expect(got).toEqual(['none:12345', 'all:12345'])
})
