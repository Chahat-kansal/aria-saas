'use client'
/** TEAM-7 — small pieces the week grid, the day and the phone list share: one column's figure, hidden words for a screen reader, the look as CSS names. */
import type { CSSProperties } from 'react'
import { hatchOf, LOOKS, type Colours, type Look } from '@/lib/staff/schedule-look'
import { COLS, type Col, type Row } from '@/lib/staff/schedule-rows'

export const bare: CSSProperties = { background: 'none', border: 'none', padding: 0, margin: 0, font: 'inherit', color: 'inherit', textAlign: 'left', cursor: 'pointer', minHeight: 0, minWidth: 0 }
export const hide: CSSProperties = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' }
/** The app's own colour names, set to the look, for the views that draw with them. A sheet or panel over the page is dark until the Team section's own look (TeamLook) is round it; then it takes that. */
export function skin(look: Look): CSSProperties { const c = LOOKS[look]; return { '--bg-surface': c.paper, '--bg-elevated': c.up, '--text-primary': c.text, '--text-secondary': c.muted, '--divider': c.line, '--sk-ok': c.accent, '--sk-warn': c.warnInk, '--sk-over': c.over, '--sk-hatch': hatchOf(c), color: c.text } as CSSProperties }
export const DARK = '[data-skin]:not([data-team-look] *) :is(.team-sheet,[data-shift-panel]){--bg-surface:#13201a;--bg-elevated:#1b2a23;--text-primary:#E8EDE7;--text-secondary:#A8B5A8;--divider:rgba(232,237,231,.14)}'

/** One column of one person: short on screen, whole for a screen reader. Not known is a dash, never a nought. */
export function ColCell({ x, c, k, size = 12 }: { x: Row; c: Col; k: Colours; size?: number }) {
  const p = x.p, d = x.diff, base: CSSProperties = { width: COLS[c].slim, flexShrink: 0, boxSizing: 'border-box', padding: '0 3px', fontSize: size, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontVariantNumeric: 'tabular-nums', color: k.muted, position: 'relative' }, named = { 'data-testid': 'roster-col', 'data-col': c }
  if (c === 'hours') return <span {...named} data-value={x.hours} title={COLS[c].help} style={{ ...base, textAlign: 'right', color: x.hours > 38 ? k.over : k.text, fontWeight: 600 }}>{x.cells.hours.replace(' h', '')}<span style={hide}> hours rostered</span></span>
  if (c === 'agreed') { const t = x.cells.agreed; return <span {...named} data-value={p.agreed ?? 'unknown'} title={t} style={{ ...base, textAlign: 'right' }}>{p.agreed !== null ? <>{t.replace(' h agreed', '')}<span style={hide}> hours agreed</span></> : t === 'not recorded' ? <><span aria-hidden>–</span><span style={hide}>agreed hours not recorded</span></> : t.replace(/^wants /, '').replace(/ hours?( a week)?$/, '').replace(' to ', '–')}</span> }
  if (c === 'diff') return <span {...named} data-value={d ?? 'unknown'} title={d === null ? 'No agreed hours to compare with' : d === 0 ? 'On their hours' : `${Math.abs(d)} hours ${d > 0 ? 'over' : 'under'}`} style={{ ...base, textAlign: 'right', fontWeight: d ? 700 : 400, color: d === null || d === 0 ? k.muted : d > 0 ? k.over : k.under }}>{d === null ? <span aria-hidden>–</span> : <>{x.cells.diff}<span style={hide}>{d === 0 ? ' on their hours' : ` hours ${d > 0 ? 'over' : 'under'}`}</span></>}</span>
  if (c === 'phone' && /\d/.test(x.cells.phone)) return <a {...named} href={`tel:${x.cells.phone}`} className="m-tap-ok" style={{ ...base, color: k.text }}>{x.cells.phone}</a>
  return <span {...named} data-value={c === 'shifts' ? x.count : undefined} title={`${COLS[c].label}: ${x.cells[c]}`} style={base}>{c === 'area' && !x.areas ? <span aria-hidden>–</span> : x.cells[c]}</span>
}
