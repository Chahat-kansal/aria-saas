'use client'
/** MS-MONEY — the top of the phone's Today. Opens the Money page; the five menu places stay as they are. */
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useReader } from '@/lib/query/use-read'
import { BORDER, INK, SUBTEXT } from '@/app/owner/theme'
import type { PhoneMoney } from '@/lib/money/load'

/** null = on its way; 'failed' = could not be read. */
export function usePhoneMoney(businessId: string, full: boolean) {
  const [data, setData] = useState<(PhoneMoney & { can_edit: boolean }) | 'failed' | null>(null)
  const read = useReader()
  const load = useCallback(async () => {
    try { setData(await read<PhoneMoney & { can_edit: boolean }>('/api/money/today?business_id=' + encodeURIComponent(businessId) + (full ? '&full=1' : ''), { what: 'your money', fresh: true })) } catch { setData(d => (d && d !== 'failed' ? d : 'failed')) }
  }, [businessId, full, read])
  useEffect(() => { void load() }, [load])
  return { data, load }
}

export function MoneyCard({ businessId, slug }: { businessId: string; slug: string }) {
  const { data } = usePhoneMoney(businessId, false)
  return (
    <Link href={'/owner/' + slug + '/money'} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, background: '#fff', border: '1px solid ' + BORDER, borderRadius: 16, padding: 16, marginBottom: 20, textDecoration: 'none', color: INK, minHeight: 84 }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 13, color: SUBTEXT }}>Made today, so far{data && data !== 'failed' && data.day_words ? ` (${data.day_words})` : ''}</div>
        <div style={{ fontWeight: 700, fontSize: data && data !== 'failed' && data.today.certain !== 'not_known' ? 24 : 16, lineHeight: 1.25, marginTop: 2, overflowWrap: 'anywhere' }}>{data === null ? 'Adding up…' : data === 'failed' ? 'Couldn’t add it up just now' : data.today.headline}</div>
        {data && data !== 'failed' && data.today.certain !== 'not_known' && data.today.missing[0] && <div style={{ fontSize: 13, color: SUBTEXT, marginTop: 2 }}>{data.today.missing.map(m => m.short).join(', ')}</div>}
      </div>
      <span style={{ fontSize: 14, fontWeight: 600, flexShrink: 0 }}>Money</span>
    </Link>
  )
}
