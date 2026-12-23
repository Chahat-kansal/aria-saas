'use client'
import { awayWord } from '@/lib/staff/dayline'
import { createElement as h, useState, type ReactElement } from 'react'
import { formatComputedAt } from '@/lib/aria/figure-receipt'
import type { CardFigure, PriceCard } from '@/lib/staff/roster-price-card'

// MB1 PRICED-ROSTER P2 — the card's VIEW. Written with createElement rather than JSX ON PURPOSE:
// the unit runner (vitest, tsconfig `jsx: preserve`) cannot parse JSX, and this view must be
// rendered by a test (VERIFICATION STANDARD — rendered output, not compilation). A .ts file with
// no JSX is the one shape both Next and the runner load as-is.

const muted = 'rgba(255,255,255,0.45)'

function FigureView({ f }: { f: CardFigure }): ReactElement {
  const [open, setOpen] = useState(false)
  const value = f.receipt
    ? h('button', {
      type: 'button', onClick: () => setOpen(v => !v), className: 'text-left font-medium text-white',
      style: { borderBottom: '1px dotted rgba(127,184,151,0.6)' }, 'data-receipt-source': f.receipt.source,
    }, f.display)
    : h('span', { className: 'font-medium', style: { color: 'rgba(255,255,255,0.55)' }, 'data-unknown': '1' }, f.display)
  return h('div', { className: 'min-w-0' },
    f.label ? h('div', { className: 'text-[11px]', style: { color: muted } }, f.label) : null,
    value,
    f.note ? h('div', { className: 'text-[11px] mt-0.5', style: { color: 'rgba(255,255,255,0.4)' } }, f.note) : null,
    open && f.receipt
      ? h('div', { className: 'text-[11px] mt-1 rounded-md p-2', style: { background: 'rgba(127,184,151,0.08)', color: '#7FB897' } },
        h('div', null, 'From: ' + f.receipt.source),
        f.receipt.window ? h('div', null, 'Window: ' + f.receipt.window) : null,
        h('div', null, 'Computed: ' + formatComputedAt(f.receipt.computedAt)))
      : null,
  )
}

const DAY_LABEL: Record<string, string> = { weekday: '', saturday: 'Sat rate', sunday: 'Sun rate', public_holiday: 'public holiday' }

function PayChecksView({ pc }: { pc: NonNullable<PriceCard['pay_checks']> }): ReactElement {
  const head = pc.flagged.length > 0
    ? 'Pay check: ' + pc.flagged.length + ' shift' + (pc.flagged.length === 1 ? '' : 's') + ' to check'
    : 'Pay check: nothing to check across ' + pc.checked_count + ' shift' + (pc.checked_count === 1 ? '' : 's')
  return h('div', { 'data-testid': 'roster-pay-checks' },
    h('div', { className: 'text-[11px] mb-1', style: { color: pc.flagged.length > 0 ? '#f59e0b' : muted } }, head),
    pc.flagged.length > 0
      ? h('div', { className: 'space-y-1' }, ...pc.flagged.map(c =>
        h('div', { key: c.shift_id, className: 'text-xs', style: { color: 'rgba(255,255,255,0.75)' } },
          'Check · ' + c.staff_name + ' · ' + c.date + ': ' + c.reasons.join('; '))))
      : null,
    pc.unknown_count > 0
      ? h('div', { className: 'text-[11px] mt-0.5', style: { color: 'rgba(255,255,255,0.4)' } },
        pc.unknown_count + ' shift' + (pc.unknown_count === 1 ? '' : 's') + ' not checked: pay unknown')
      : null,
    h('div', { className: 'text-[11px] mt-0.5', style: { color: 'rgba(255,255,255,0.35)' } }, pc.disclaimer + ' Table: ' + pc.award_name + '.'),
  )
}

function money(cents: number | null): string {
  return cents == null ? 'unknown' : '$' + (cents / 100).toFixed(2)
}

function CoverView({ needs }: { needs: NonNullable<PriceCard['cover']> }): ReactElement {
  return h('div', { 'data-testid': 'roster-cover' },
    h('div', { className: 'text-[11px] mb-1', style: { color: '#f59e0b' } },
      'Cover needed: ' + needs.length + ' shift' + (needs.length === 1 ? '' : 's') + ' land on leave'),
    ...needs.map(n => h('div', { key: n.shift_id, className: 'text-xs mb-1.5', style: { color: 'rgba(255,255,255,0.75)' } },
      h('div', null, n.absent_name + ' · ' + n.date + ' ' + n.start_hhmm + '–' + n.end_hhmm
        + (n.role ? ' · ' + n.role : '') + ' · ' + awayWord(n.leave_type, true).toLowerCase()
        + (n.leave_status === 'pending' ? ' (pending)' : '')
        + ' · forecast sales ' + (n.forecast_sales == null ? 'unknown' : '$' + n.forecast_sales.toFixed(2))),
      n.candidates.length > 0
        ? h('div', { style: { color: muted } }, 'Could cover: ' + n.candidates.map((c, i) =>
          (i + 1) + '. ' + c.name + ' (' + money(c.cost_cents) + (c.skill_match === false ? ', not listed for this role' : '')
          + ', ' + c.hours_this_week.toFixed(1) + 'h this week)').join('  '))
        : null,
      n.knock_on ? h('div', { style: { color: '#f59e0b' } }, n.knock_on) : null,
    )),
    h('div', { className: 'text-[11px]', style: { color: 'rgba(255,255,255,0.35)' } }, 'Suggestions only. Aria has not contacted anyone.'),
  )
}

export function RosterPriceCardView({ card }: { card: PriceCard }): ReactElement {
  const costliest = card.costliest.length === 0 ? null : h('div', null,
    h('div', { className: 'text-[11px] mb-1', style: { color: muted } }, 'Costliest shifts'),
    h('div', { className: 'space-y-1.5' }, ...card.costliest.map(c =>
      h('div', { key: c.shift.id, className: 'flex items-start justify-between gap-3 text-xs' },
        h('span', { style: { color: 'rgba(255,255,255,0.75)' } },
          c.shift.staff_name + ' · ' + c.shift.date + ' ' + c.shift.start_hhmm + '–' + c.shift.end_hhmm + ' · ' + c.shift.hours.toFixed(1) + 'h',
          c.shift.overtime_hours > 0 ? h('span', { style: { color: '#f59e0b' } }, ' · ' + c.shift.overtime_hours.toFixed(1) + 'h overtime') : null,
          DAY_LABEL[c.shift.day_type] ? h('span', { style: { color: muted } }, ' · ' + DAY_LABEL[c.shift.day_type]) : null,
        ),
        h(FigureView, { f: { ...c.figure, label: '' } }),
      ))))

  return h('div', {
    className: 'rounded-xl p-4 space-y-3', 'data-testid': 'roster-price-card',
    style: { background: 'rgba(45,82,64,0.18)', border: '1px solid rgba(127,184,151,0.25)' },
  },
  h('div', { className: 'flex items-baseline justify-between gap-2 flex-wrap' },
    h('span', { className: 'text-sm font-medium', style: { color: '#7FB897' } }, 'Before you publish: what this roster costs'),
    h('span', { className: 'text-[11px]', style: { color: 'rgba(255,255,255,0.4)' } }, 'Advisory only. Publishing is not blocked. Tap a figure for its source.'),
  ),
  h('div', { className: 'grid gap-3', style: { gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' } },
    ...card.headline.map(f => h(FigureView, { key: f.key, f }))),
  costliest,
  card.pay_checks ? h(PayChecksView, { pc: card.pay_checks }) : null,
  // FIX-MONEY-1 P8 — what the award engine could not confirm; each was priced at the higher rate.
  card.pay_flags && card.pay_flags.length > 0
    ? h('div', { 'data-testid': 'roster-pay-flags', className: 'space-y-0.5' },
      ...card.pay_flags.map(f => h('div', { key: f.flag, className: 'text-[11px]', style: { color: '#f59e0b' } },
        f.shifts + ' shift' + (f.shifts === 1 ? '' : 's') + ': ' + f.text)))
    : null,
  card.cover && card.cover.length > 0 ? h(CoverView, { needs: card.cover }) : null,
  )
}
