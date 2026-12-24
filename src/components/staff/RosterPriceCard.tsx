'use client'
import { useEffect, useRef, useState } from 'react'
import type { PriceCard } from '@/lib/staff/roster-price-card'
import type { PricedDay } from '@/lib/staff/roster-price'
import { RosterPriceCardView } from './roster-price-card-view'

// MB1 PRICED-ROSTER P2 — the publish-moment card. Advisory: it never disables Publish (D2 parked).
// Owner-only: the route answers 403 for anyone else and this renders nothing.
// The view lives in roster-price-card-view.ts so a unit test can render it (see that file).

interface DraftLike { id: string; staff_member_id: string; staff_name: string; start_time: string; end_time: string; break_minutes: number; role: string | null; cost_cents: number }

/** Fetches the priced card for the draft on screen; re-prices 700ms after the draft stops changing. */
export default function RosterPriceCard<T extends DraftLike>({ weekStart, shifts, onPriced }: {
  weekStart: string
  shifts: T[]
  /** Called with the card and the exact draft it priced (MB1 P5 keeps that draft as its baseline). */
  onPriced?: (card: PriceCard, shifts: T[], days: PricedDay[]) => void
}) {
  const [card, setCard] = useState<PriceCard | null>(null)
  const [hidden, setHidden] = useState(false)
  const seq = useRef(0)

  useEffect(() => {
    if (shifts.length === 0) { setCard(null); return }
    const mine = ++seq.current
    const t = setTimeout(async () => {
      try {
        const res = await fetch('/api/staff/roster/price', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ week_start: weekStart, shifts }),
        })
        if (res.status === 403) { setHidden(true); return }
        if (!res.ok) return
        const data = await res.json() as { card?: PriceCard; priced?: { days?: PricedDay[] } }
        if (mine !== seq.current || !data.card) return
        setCard(data.card)
        onPriced?.(data.card, shifts, data.priced?.days ?? [])
      } catch { /* advisory card — a failed read leaves the roster page untouched */ }
    }, 700)
    return () => clearTimeout(t)
  }, [weekStart, shifts, onPriced])

  if (hidden || !card) return null
  return <RosterPriceCardView card={card} />
}
