/** CANOPY-SHIFT-1 — the day drawn as land: each hour's takings is the height of the ground at that hour. Pure, so it can be tested. */
export interface Span { from: number; to: number }
/** The hours on screen: the shop's own hours, stretched to cover any hour that had a sale. */
export function daySpan(hours: { open: number; close: number } | null, ...sales: Array<Record<number, number>>): Span {
  const sold = sales.flatMap(s => Object.entries(s).filter(([, v]) => v > 0).map(([h]) => Number(h)))
  const from = Math.min(hours?.open ?? 8, ...sold), to = Math.max(hours?.close ?? 17, ...sold.map(h => h + 1))
  return { from: Math.floor(from) - 1, to: Math.ceil(to) + 1 }
}
export const xOf = (hour: number, s: Span) => Math.max(0, Math.min(1, (hour - s.from) / (s.to - s.from)))
/** One point an hour, at the middle of it, 0 to 1 high. `top` is shared by both lines, so today and a usual day can be compared. */
export function ridge(by: Record<number, number>, s: Span, top: number): Array<[number, number]> {
  const pts: Array<[number, number]> = [[0, 0]]
  for (let h = s.from + 1; h < s.to - 1; h++) pts.push([xOf(h + 0.5, s), top > 0 ? Math.max(0, by[h] ?? 0) / top : 0])
  return [...pts, [1, 0]]
}
/** A smooth line through the points that never dips under or over them (each curve leaves and arrives level). */
export function curve(pts: Array<[number, number]>, w: number, base: number, high: number): string {
  const q = pts.map(([x, y]) => [x * w, base - y * high] as const)
  return q.slice(1).reduce((d, [x, y], i) => { const [px, py] = q[i], m = (px + x) / 2; return `${d} C ${m.toFixed(1)} ${py.toFixed(1)}, ${m.toFixed(1)} ${y.toFixed(1)}, ${x.toFixed(1)} ${y.toFixed(1)}` }, `M ${q[0][0].toFixed(1)} ${q[0][1].toFixed(1)}`)
}
/** Which light the screen is in. Closed is always night: the day is over whatever the clock says. */
export function lightOf(phase: 'before' | 'running' | 'closed', hour: number): 'dawn' | 'day' | 'dusk' | 'night' {
  if (phase === 'closed') return 'night'
  if (phase === 'before') return 'dawn'
  return hour < 6 || hour >= 20.5 ? 'night' : hour < 8 ? 'dawn' : hour >= 17 ? 'dusk' : 'day'
}
