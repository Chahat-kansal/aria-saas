'use client'
// STEAL-1 P4 — one line, or nothing at all. It loads on its own, after everything else is on screen;
// if it is slow, fails, or has nothing exact to say, the customer sees no trace of it.
import { useEffect, useState, type CSSProperties } from 'react'

const REAL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-/i
const GIVE_UP_MS = 3_000

export function ClosestRewardLine({ customerId, saleId, style }: { customerId: string | null | undefined; saleId?: string; style?: CSSProperties }) {
  const [line, setLine] = useState<string | null>(null)
  useEffect(() => {
    setLine(null)
    // A receipt starts with a TEMP- id until the sale has synced; training sales never get a real one.
    if (!customerId || !REAL_ID.test(customerId) || (saleId !== undefined && !REAL_ID.test(saleId))) return
    const ctl = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const ask = async (triesLeft: number) => {
      const stop = setTimeout(() => ctl.abort(), GIVE_UP_MS)
      try {
        const q = new URLSearchParams({ customer_id: customerId, ...(saleId ? { sale_id: saleId } : {}) })
        const r = await fetch('/api/loyalty/closest-reward?' + q, { signal: ctl.signal })
        const d = r.ok ? await r.json() : null
        if (ctl.signal.aborted) return
        if (d?.line) setLine(d.line as string)
        // The points for this sale are still being added up: look again, twice at most.
        else if (d?.ready === false && triesLeft > 0) timer = setTimeout(() => void ask(triesLeft - 1), 2_000)
      } catch { /* silent on purpose */ } finally { clearTimeout(stop) }
    }
    void ask(saleId ? 2 : 0)
    return () => { ctl.abort(); clearTimeout(timer) }
  }, [customerId, saleId])
  return line ? <div style={style}>{line}</div> : null
}
