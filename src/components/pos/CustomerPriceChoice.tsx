'use client'
import { useRead } from '@/lib/query/use-read'

export interface PriceChoice { group_id: string | null; list_id: string | null }
/** M107 — which group and price list a customer is on. Shown only in a shop that has any. */
export default function CustomerPriceChoice({ customerId, value, onChange, field, label }: { customerId: string; value: PriceChoice | null; onChange: (c: PriceChoice) => void; field: React.CSSProperties; label: React.CSSProperties }) {
  const groups = useRead<{ groups: Array<{ id: string; name: string }> }>('/api/pos/customer-groups').data?.groups ?? []
  const lists = useRead<{ price_lists: Array<{ id: string; name: string }> }>('/api/pos/price-lists').data?.price_lists ?? []
  const any = groups.length > 0 || lists.length > 0
  const now = useRead<{ standing: { groups: string[]; list: string | null } }>(any ? '/api/pos/customer-prices?customer_id=' + encodeURIComponent(customerId) : null).data?.standing
  if (!any || !now) return null
  const c = value ?? { group_id: now.groups[0] ?? null, list_id: now.list }
  const pick = (text: string, none: string, v: string | null, from: Array<{ id: string; name: string }>, set: (v: string | null) => void) => from.length > 0 && (
    <label style={label}>{text}<select style={field} value={v ?? ''} onChange={e => set(e.target.value || null)}><option value="">{none}</option>{from.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>)
  return <>{pick('Group', 'No group', c.group_id, groups, v => onChange({ ...c, group_id: v }))}{pick('Own price list', 'None', c.list_id, lists, v => onChange({ ...c, list_id: v }))}</>
}
