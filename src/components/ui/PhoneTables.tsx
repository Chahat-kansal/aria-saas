'use client'
// PHONE-PASS — see lib/ui/phone-tables.ts. Marks tables that do not fit with `data-phone-cards` and gives each cell its
// heading as `data-label`. Only attributes React does not manage are written, so a re-render never fights it.
import { useEffect } from 'react'
import { cellLabels, shouldBecomeCards } from '@/lib/ui/phone-tables'

function check(table: HTMLTableElement) {
  const head = table.tHead
  if (!head || table.dataset.phoneCards === undefined) {
    if (!head) return
    const box = table.parentElement
    const heads = head.rows[0]?.cells ?? []
    if (!shouldBecomeCards({
      phone: window.matchMedia('(max-width: 640px)').matches,
      simple: head.rows.length === 1 && !table.querySelector('[rowspan]'),
      columns: heads.length,
      tableWidth: table.scrollWidth,
      boxWidth: box?.clientWidth ?? 0,
      optedOut: table.dataset.keepTable !== undefined || !!table.closest('.m-table-cards'),
    })) return
    table.dataset.phoneCards = ''
  }
  const headings = Array.from(head.rows[0]?.cells ?? []).map(c => c.textContent ?? '')
  for (const body of [...Array.from(table.tBodies), ...(table.tFoot ? [table.tFoot] : [])]) for (const row of Array.from(body.rows)) {
    const cells = Array.from(row.cells)
    cellLabels(headings, cells.map(c => c.colSpan)).forEach((label, i) => {
      if (label && cells[i].dataset.label === undefined) cells[i].dataset.label = label
    })
  }
}

export default function PhoneTables() {
  useEffect(() => {
    if (!window.matchMedia('(max-width: 640px)').matches) return
    const main = document.getElementById('main-content')
    if (!main) return
    let frame = 0
    const run = () => { frame = 0; main.querySelectorAll('table').forEach(check) }
    const soon = () => { if (!frame) frame = requestAnimationFrame(run) }
    const seen = new MutationObserver(soon)
    seen.observe(main, { childList: true, subtree: true })
    window.addEventListener('resize', soon)
    soon()
    return () => { seen.disconnect(); window.removeEventListener('resize', soon); if (frame) cancelAnimationFrame(frame) }
  }, [])
  return null
}
