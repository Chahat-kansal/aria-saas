'use client'
import { useEffect, useState } from 'react'

const asked = new Map<string, Promise<boolean>>()
const ask = (of: string) => { const was = asked.get(of); if (was) return was; const p = fetch('/api/public/powered-by?of=' + encodeURIComponent(of)).then(r => r.json()).then(d => d?.shown !== false).catch(() => true); asked.set(of, p); return p }
/** M80-2 — "Powered by Aria" on a shop's customer page, unless the shop hides it. Its space is kept while that is asked, so nothing jumps and it is never shown by mistake. */
export default function PoweredBy({ of, words = 'Powered by Aria', before, after }: { of: string | null | undefined; words?: string; before?: string; after?: string }) {
  const [shown, setShown] = useState<boolean | null>(of ? null : true)
  useEffect(() => { let on = true; if (of) void ask(of).then(s => { if (on) setShown(s) }); return () => { on = false } }, [of])
  return shown === false ? null : <span style={shown === null ? { visibility: 'hidden' } : undefined}>{before}{words}{after}</span>
}
