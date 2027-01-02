'use client'
/** ARIA-PHONE-2 — the drawings that make Chahat's two designs: the A, the orb, the ask bar, the weather, the ring and the bars. */
import { Cloud, CloudFog, CloudLightning, CloudRain, CloudSun, Mic, Moon, ScanLine, Snowflake, Sun } from 'lucide-react'

export function AMark({ size, plain }: { size?: number; plain?: boolean }) {
  // two colours of the same gradient cannot share one page, so the white one is drawn without any
  const [l, r, b] = plain ? ['#ffffffd9', '#fff', '#ffffff'] : ['url(#ap-a1)', 'url(#ap-a2)', 'var(--a1)']
  return (
    <svg className="ap-a" viewBox="0 0 100 92" width={size} height={size ? size * 0.92 : undefined} aria-hidden="true">
      {!plain && <defs><linearGradient id="ap-a1" x1="0" y1="1" x2=".8" y2="0"><stop stopColor="var(--a1)" /><stop offset="1" stopColor="var(--a2)" /></linearGradient><linearGradient id="ap-a2" x1="0" y1="0" x2="1" y2="1"><stop stopColor="var(--a2)" /><stop offset="1" stopColor="var(--a3)" /></linearGradient></defs>}
      <path d="M37 13Q50-9 63 13L97 78Q102 90 89 91H77Q71 91 68 85L50 44 32 85Q29 91 23 91H11Q-2 90 3 78Z" fill={l} />
      <path d="M50 2Q58 3 63 13L97 78Q102 90 89 91H77Q71 91 68 85L50 44Z" fill={r} /><path d="M32 85Q40 62 62 72L68 85Q48 66 32 85Z" fill={b} opacity=".75" />
    </svg>
  )
}
export const Orb = () => <span className="ap-orb"><AMark plain /></span>
export function Ask({ say, scan, bar, mic }: { say: (el: HTMLElement) => void; /** The microphone on its own: opens listening. */ mic?: () => void; scan?: (el: HTMLElement) => void; bar: boolean }) {
  return (
    <div className="ap-ask" data-bar={bar || undefined}>
      {!bar && <button type="button" className="ap-orbb" aria-label="Open Aria" onClick={e => say(e.currentTarget)}><Orb /></button>}
      <div><button type="button" className="ap-say" onClick={e => say(e.currentTarget)}>{bar && <Orb />}<span>Ask Aria</span>{!mic && <Mic size={20} strokeWidth={2} aria-hidden="true" />}</button>{mic && <button type="button" className="ap-mic" aria-label="Talk to Aria" onClick={mic}><Mic size={20} strokeWidth={2} aria-hidden="true" /></button>}
        {scan && <button type="button" className="ap-scan" aria-label="Scan a receipt" onClick={e => scan(e.currentTarget)}><ScanLine size={20} strokeWidth={2} aria-hidden="true" /></button>}</div>
    </div>
  )
}
export const Hello = ({ hour, name, shop }: { hour: number | null; name: string; shop: string }) => (
  <div className="ap-hello"><p><AMark size={34} />AriaOS</p><h1>{hour === null ? ' ' : hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'}{name && <><br />{name} <span aria-hidden="true">👋</span></>}</h1><small>{shop}</small></div>
)

export interface Weather { current?: { temperature_2m?: number; weather_code?: number; is_day?: number }; daily?: { temperature_2m_max?: number[]; temperature_2m_min?: number[] } | null }
/** Open-Meteo's codes in plain words. */
export function sky(code: number | undefined, day = true): [string, typeof Sun] | null {
  if (code === undefined) return null
  if (code === 0) return day ? ['Sunny', Sun] : ['Clear', Moon]
  if (code <= 2) return [day ? 'Mostly sunny' : 'Mostly clear', CloudSun]
  if (code === 3) return ['Cloudy', Cloud]
  if (code <= 48) return ['Fog', CloudFog]
  if (code <= 67 || (code >= 80 && code <= 82)) return [code >= 80 ? 'Showers' : code < 60 ? 'Drizzle' : 'Rain', CloudRain]
  if (code <= 86) return ['Snow', Snowflake]
  return ['Storms', CloudLightning]
}
export function WeatherFace({ w, label }: { w: Weather | null; label: string }) {
  const s = sky(w?.current?.weather_code, w?.current?.is_day !== 0), t = w?.current?.temperature_2m, hi = w?.daily?.temperature_2m_max?.[0], lo = w?.daily?.temperature_2m_min?.[0], I = s?.[1]
  return <><small>{label}</small><span className="ap-temp">{t === undefined ? <em>{w ? 'The weather did not load' : 'Looking outside'}</em> : <><strong>{Math.round(t)}<sup>°C</sup></strong>{I && <I size={40} strokeWidth={1.6} aria-hidden="true" />}</>}</span>{s && <em>{s[0]}</em>}{hi !== undefined && lo !== undefined && <em>↑ {Math.round(hi)}°&ensp;↓ {Math.round(lo)}°</em>}</>
}
/** The last seven days of takings, today last. */
export function Bars({ days }: { days: number[] }) {
  const top = Math.max(...days, 1)
  return <span className="ap-bars" aria-hidden="true">{days.map((d, i) => <i key={i} data-now={i === days.length - 1 || undefined} style={{ height: Math.max(5, (d / top) * 100) + '%' }} />)}</span>
}
/** How much of today's decisions are dealt with. */
export function Ring({ done, left }: { done: number; left: number }) {
  const p = done + left ? done / (done + left) : 1
  return <span className="ap-ringc"><svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="34" /><circle cx="40" cy="40" r="34" pathLength={100} strokeDasharray={Math.max(0.01, p * 100) + ' 100'} transform="rotate(-90 40 40)" /></svg><b>{Math.round(p * 100)}%</b><small>done</small></span>
}
