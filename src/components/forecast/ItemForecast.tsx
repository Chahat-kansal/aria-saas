'use client'
import { useRead } from '@/lib/query/use-read'
import { forecastWords, type ItemForecast } from '@/lib/forecast/item-forecast'

export interface ItemForecasts { from: string; days: number; no_state?: boolean; items: Record<string, ItemForecast> }
/** M140 — one request for a list of items. `from` left out = tomorrow. */
export function useItemForecasts(ids: string[], days: number, from?: string) {
  const some = [...new Set(ids)].sort().slice(0, 60)
  return useRead<ItemForecasts>(some.length ? `/api/pos/forecast/items?ids=${some.join(',')}&days=${days}${from ? `&from=${from}` : ''}` : null, { what: 'the forecast', quiet: true })
}
/** Said once for the whole list. */
export function ForecastNote({ read, dim = 'inherit' }: { read: ReturnType<typeof useItemForecasts>; dim?: string }) {
  return read.data?.no_state ? <p style={{ fontSize: 13, color: dim, margin: '0 0 10px' }}>The forecasts do not know your public holidays yet: set your state in <a href="/dashboard/settings" style={{ color: '#9AD0B2' }}>Settings</a>.</p> : null
}
/** What to expect, the last four, how far out it has been. Nothing at all while it is being read. */
export function ForecastLines({ read, id, color = 'inherit', dim = 'inherit' }: { read: ReturnType<typeof useItemForecasts>; id: string; color?: string; dim?: string }) {
  const f = read.data?.items[id]
  if (!f) return read.error ? <p style={{ fontSize: 12.5, color: dim, margin: '4px 0 0' }}>The forecast could not be read.</p> : null
  return <ForecastText f={f} days={read.data!.days} from={read.data!.from} color={color} dim={dim} />
}
export function ForecastText({ f, days, from, color = 'inherit', dim = 'inherit' }: { f: ItemForecast; days: number; from: string; color?: string; dim?: string }) {
  const w = forecastWords(f, days, from)
  return (
    <div data-testid="item-forecast" style={{ fontSize: 12.5, lineHeight: 1.45, marginTop: 4, whiteSpace: 'normal' }}>
      <div style={{ color, fontWeight: 600 }}>{w.expect}</div>
      {w.before && <div style={{ color: dim }}>{w.before}</div>}
      {w.notes.map(n => <div key={n} style={{ color: dim }}>{n}</div>)}
      {w.accuracy && <div style={{ color: dim }}>{w.accuracy}</div>}
    </div>
  )
}
