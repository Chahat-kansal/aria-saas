/**
 * ARIA-PHONE-1 — the phone's icons. Simple filled shapes in one squircle, all drawn for Aria.
 * COLOUR MEANS THE AREA (the same areas as the menu), so stock is always amber and money is always green.
 * The phone's own apps have no colour: that is how the business and the phone are told apart.
 */
import type { ReactNode } from 'react'
import type { Area } from '@/components/dashboard/next/areas'

export type Tone = Area | 'Phone'
const TONE: Record<Tone, [string, string]> = {
  Home: ['#4b8f71', '#153a2c'], Till: ['#35b3b4', '#0b6f78'], Stock: ['#f6a13f', '#d9690f'], Customers: ['#fb6f87', '#d42a50'], Team: ['#6489f7', '#2f4cd6'],
  Money: ['#3cc585', '#0f854d'], Marketing: ['#b176f0', '#7530c8'], Warehouse: ['#8f9db3', '#54617a'], Visa: ['#58b0ee', '#1a6fc4'], Settings: ['#a3abb8', '#646b78'], Phone: ['', ''],
}
/** The plain colour a page opens with. */
export const toneTop = (t: Tone) => TONE[t][0]
export const toneColor = (t: Tone) => (t === 'Phone' ? '#3a3f47' : TONE[t][1])

const SQ = (() => { const f = (v: number) => Math.sign(v) * Math.abs(v) ** 0.4; let p = ''; for (let i = 0; i < 96; i++) { const t = (i / 96) * 2 * Math.PI; p += (i ? 'L' : 'M') + (50 + 50 * f(Math.cos(t))).toFixed(1) + ' ' + (50 + 50 * f(Math.sin(t))).toFixed(1) } return p + 'Z' })()
/** The lower edge of the same shape, for the frosted band (Lilac and Green). */
const BAND = (() => { const p = SQ.slice(1, -1).split('L').map(x => x.split(' ').map(Number)); return 'M' + p.map(([x, y]) => x + ' ' + Math.max(y, 69)).join('L') + 'Z' })()
/** Once per screen: the shape and colours every icon points at. */
export function IconDefs() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true"><defs>
      <path id="ap-sq" d={SQ} /><path id="ap-band" d={BAND} />
      <linearGradient id="ap-frost" x2="0" y2="1"><stop stopColor="#fff" stopOpacity=".46" /><stop offset="1" stopColor="#fff" stopOpacity=".16" /></linearGradient>
      {(Object.keys(TONE) as Tone[]).filter(t => t !== 'Phone').map(t => <linearGradient key={t} id={'ap-t-' + t} x2="0" y2="1"><stop stopColor={'var(--a-' + t + ',' + TONE[t][0] + ')'} /><stop offset="1" stopColor={'var(--b-' + t + ',' + TONE[t][1] + ')'} /></linearGradient>)}
      <linearGradient id="ap-edge" x2=".4" y2="1"><stop stopColor="#fff" stopOpacity=".7" /><stop offset=".35" stopColor="#fff" stopOpacity=".06" /><stop offset="1" stopColor="#fff" stopOpacity=".26" /></linearGradient>
      {/* lit glass (gloss.css): light from above, light gathered at the foot, and the tile's own colour falling under it */}
      <clipPath id="ap-in"><use href="#ap-sq" /></clipPath>
      <linearGradient id="ap-dome" x2="0" y2="1"><stop stopColor="#fff" stopOpacity=".72" /><stop offset=".55" stopColor="#fff" stopOpacity=".2" /><stop offset="1" stopColor="#fff" stopOpacity=".05" /></linearGradient>
      <radialGradient id="ap-foot"><stop stopColor="#fff" stopOpacity=".62" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></radialGradient>
      <linearGradient id="ap-rim" x2=".25" y2="1"><stop stopColor="#fff" stopOpacity=".98" /><stop offset=".5" stopColor="#fff" stopOpacity=".38" /><stop offset="1" stopColor="#fff" stopOpacity=".8" /></linearGradient>
      <linearGradient id="ap-ink" x2="0" y2="1"><stop offset=".35" stopColor="#fff" /><stop offset="1" stopColor="#fff" stopOpacity=".8" /></linearGradient>
      {(Object.keys(TONE) as Tone[]).map(t => <radialGradient key={t} id={'ap-u-' + t}><stop stopColor={t === 'Phone' ? 'var(--glyph)' : 'var(--g-' + t + ',var(--b-' + t + ',' + TONE[t][1] + '))'} stopOpacity=".6" /><stop offset="1" stopColor={t === 'Phone' ? 'var(--glyph)' : 'var(--g-' + t + ',var(--b-' + t + ',' + TONE[t][1] + '))'} stopOpacity="0" /></radialGradient>)}
      <linearGradient id="ap-gold" x2="0" y2="1"><stop stopColor="#ffe3a6" /><stop offset="1" stopColor="#e0a84e" /></linearGradient>
    </defs></svg>
  )
}

/** Drawn on a 24 grid in currentColor. `k` is the tile's own colour, for details cut out of the shape. */
const G: Record<string, (k: string) => ReactNode> = {
  stock: () => <><path d="M12 2.6 20.8 7.2 12 11.8 3.2 7.2z" /><path opacity=".82" d="M3.2 8.9 11.2 13.1V21.6L3.2 17.3z" /><path opacity=".6" d="M20.8 8.9 12.8 13.1V21.6L20.8 17.3z" /></>,
  team: () => <><g opacity=".6"><circle cx="16.7" cy="8.4" r="2.9" /><path d="M17.2 20.2h3.9c.7 0 1.1-.5 1.1-1.1 0-3.3-2.4-5.5-5.5-5.5-.5 0-1 .1-1.5.2 1.3 1.4 2 3.2 2 5.3z" /></g><circle cx="8.8" cy="8.3" r="3.6" /><path d="M1.9 19c0-3.8 3.1-6.1 6.9-6.1s6.9 2.3 6.9 6.1c0 .7-.5 1.2-1.2 1.2H3.1c-.7 0-1.2-.5-1.2-1.2z" /></>,
  bookings: k => <><rect x="3.2" y="4.6" width="17.6" height="16.2" rx="4.2" /><rect x="7" y="2.4" width="2" height="4.4" rx="1" /><rect x="15" y="2.4" width="2" height="4.4" rx="1" /><path d="M3.2 9.6h17.6" stroke={k} strokeWidth="1.3" /><path d="m8.7 15 2.3 2.3 4.4-4.5" fill="none" stroke={k} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" /></>,
  loyalty: () => <path d="M12 20.8C5.6 16.5 2.6 13 2.6 9.1c0-3 2.3-5.2 5-5.2 1.800 0 3.400.9 4.400 2.500 1-1.600 2.600-2.500 4.400-2.500 2.700 0 5 2.200 5 5.200 0 3.900-3 7.400-9.400 11.700z" />,
  money: k => <><circle cx="12" cy="12" r="9.3" /><path d="M14.9 9.3c-.4-1.2-1.5-1.8-2.9-1.8-1.7 0-2.9.8-2.9 2.100 0 3.100 6 1.500 6 4.700 0 1.400-1.300 2.200-3.100 2.200-1.600 0-2.800-.7-3.200-2M12 5.900v12.200" fill="none" stroke={k} strokeWidth="1.7" strokeLinecap="round" /></>,
  reports: () => <><rect x="3.4" y="12" width="4.6" height="8.6" rx="1.5" opacity=".6" /><rect x="9.7" y="7.6" width="4.6" height="13" rx="1.5" opacity=".8" /><rect x="16" y="3.4" width="4.6" height="17.2" rx="1.5" /></>,
  marketing: () => <><path d="M20 4.300v13.200c0 .9-1 1.300-1.700.7-2-1.700-4.500-2.800-7.500-2.900V6.500c3-.1 5.500-1.200 7.500-2.900.7-.6 1.700-.2 1.700.7z" /><path opacity=".72" d="M9.500 6.500H7.100a4.400 4.400 0 0 0 0 8.800h2.400z" /><path d="M6.600 16.500h3.300l.9 3.500c.2.800-.3 1.400-1.100 1.400h-1c-.6 0-1-.3-1.200-.9z" /></>,
  customers: () => <><circle cx="12" cy="8.2" r="4.3" /><path d="M4 19.800c0-4 3.600-6.400 8-6.400s8 2.400 8 6.400c0 .7-.5 1.200-1.200 1.200H5.200c-.7 0-1.200-.5-1.200-1.200z" /></>,
  invoices: k => <><path d="M6.300 2.600h11.400c1 0 1.800.8 1.800 1.800v17l-2.500-1.700-2.500 1.700-2.500-1.700-2.500 1.700L7 19.700l-2.500 1.700v-17c0-1 .8-1.800 1.800-1.800z" /><path d="M8.300 7.800h7.400M8.300 11.400h7.400M8.300 15h4" stroke={k} strokeWidth="1.7" strokeLinecap="round" /></>,
  reviews: () => <path stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" d="m12 3.400 2.700 5.500 6 .9-4.300 4.200 1 6-5.400-2.800L6.600 20l1-6-4.300-4.200 6-.9z" />,
  compliance: k => <><path opacity=".72" d="M12 2.300c2.300 1.600 4.700 2.400 7.400 2.600.6 0 1 .5 1 1.100 0 7.300-2.700 12.500-8.400 15.700z" /><path d="M12 2.300C9.700 3.900 7.300 4.700 4.600 4.900c-.6 0-1 .5-1 1.100 0 7.300 2.700 12.500 8.400 15.700z" /><path d="m8.300 12 2.600 2.600 4.900-5.100" fill="none" stroke={k} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" /></>,
  settings: () => <><path d="M4 8h16M4 16h16" stroke="currentColor" strokeOpacity=".62" strokeWidth="2.2" strokeLinecap="round" /><circle cx="15.4" cy="8" r="3.3" /><circle cx="8.6" cy="16" r="3.3" /></>,
  aria: () => <><path fill="url(#ap-gold)" d="M11 3.200c.9 5 2.800 6.900 7.800 7.800-5 .9-6.900 2.800-7.800 7.800-.9-5-2.800-6.900-7.800-7.800 5-.9 6.900-2.800 7.800-7.800z" /><path d="M18.300 14.900c.4 2.100 1.200 2.900 3.300 3.300-2.100.4-2.900 1.200-3.300 3.300-.4-2.100-1.200-2.900-3.300-3.300 2.100-.4 2.900-1.200 3.300-3.300z" /></>,
  ariaos: () => <g transform="translate(2.600 3.400) scale(.188)"><path opacity=".82" d="M37 13Q50-9 63 13L97 78Q102 90 89 91H77Q71 91 68 85L50 44 32 85Q29 91 23 91H11Q-2 90 3 78Z" /><path d="M50 2Q58 3 63 13L97 78Q102 90 89 91H77Q71 91 68 85L50 44Z" /><path opacity=".6" d="M32 85Q40 62 62 72L68 85Q48 66 32 85Z" /></g>,
  messages: k => <><path d="M12 3.400c5.300 0 9.500 3.500 9.500 7.900s-4.200 7.900-9.500 7.900c-1 0-2-.1-2.900-.4-1.300 1-3 1.700-4.900 1.800-.4 0-.6-.4-.4-.7.700-1 1.200-2 1.300-3.100-1.600-1.400-2.600-3.300-2.600-5.500 0-4.400 4.200-7.900 9.500-7.900z" /><path d="M7.800 9.700h8.400M7.800 13h5" stroke={k} strokeWidth="1.6" strokeLinecap="round" /></>,
  today: () => <><circle cx="12" cy="12" r="4.7" />{[0, 1, 2, 3, 4, 5, 6, 7].map(i => <rect key={i} x="11" y="1.800" width="2" height="3.600" rx="1" transform={'rotate(' + i * 45 + ' 12 12)'} />)}</>,
  'my-shop': k => <><path opacity=".62" d="M12 2.400 21.400 7.100v8.600L12 11z" /><path opacity=".82" d="M12 2.400 2.600 7.100v8.600L12 11z" /><path d="M12 11.900 21.400 16.600 12 21.400 2.600 16.600z" /><ellipse cx="12" cy="15.500" rx="3.300" ry="1.700" fill={k} /><path d="M12 15.500v2.400" stroke={k} strokeWidth="1.500" strokeLinecap="round" /></>,
  shelf: () => <><path d="M2.400 9.600h19.200v2H2.400zM2.400 19.400h19.200v2H2.400z" /><g opacity=".8"><rect x="4" y="3.400" width="4" height="5.500" rx="1.100" /><path d="M10.300 8.900V5.700l.9-1.300V2.600h1.600v1.800l.9 1.300v3.200z" /><rect x="16" y="4.600" width="4" height="4.300" rx="1.100" /></g><g opacity=".62"><rect x="4" y="14.400" width="4" height="4.300" rx="1.100" /><rect x="10" y="13.200" width="4" height="5.500" rx="1.100" /></g></>,
  replay: k => <><circle cx="12" cy="12" r="9.400" opacity=".3" /><path d="M12 2.600A9.400 9.400 0 1 1 3.900 7.200" fill="none" stroke="currentColor" strokeWidth="2.300" strokeLinecap="round" /><path d="M2.300 3.200v5.400h5.400z" /><path d="M9.900 8.200v7.600l6.200-3.800z" fill={k} /><path d="M9.900 8.200v7.600l6.200-3.800z" /></>,
  'clock-off': k => <><path d="M20.800 14.600A9.300 9.300 0 1 1 9.400 3.200a7.500 7.500 0 0 0 11.400 11.400z" /><path d="M15 3.400h4.600l-4.600 5h4.600" fill="none" stroke="currentColor" strokeWidth="1.900" strokeLinecap="round" strokeLinejoin="round" opacity=".8" /></>,
  'sales-3d': () => <>{([[3, 13, 6], [9.300, 8.600, 10.400], [15.600, 4.200, 14.800]] as const).map(([x, y, h]) => <g key={x}><path d={`M${x} ${y + 1.500}l2.700 1.300v${h}L${x} ${y + 1.500 + h - 1.300}z`} opacity=".82" /><path d={`M${x + 5.400} ${y + 1.500}l-2.700 1.300v${h}l2.700-1.300z`} opacity=".58" /><path d={`M${x + 2.700} ${y}l2.700 1.400-2.700 1.300L${x} ${y + 1.400}z`} /></g>)}</>,
  till: () => <><rect x="6.400" y="3" width="11.200" height="7" rx="1.900" opacity=".72" /><path d="M5.600 11.300h12.800c.8 0 1.500.5 1.700 1.300l1.100 4.200H2.800l1.100-4.200c.2-.8.9-1.300 1.700-1.300z" /><rect x="2.800" y="17.800" width="18.400" height="3.400" rx="1.300" opacity=".62" /></>,
  'sys-phone': () => <path d="M7.700 3.200c.7 0 1.300.4 1.500 1.100l.9 2.700c.2.600 0 1.200-.4 1.600L8.300 9.900c1.200 2.500 3.200 4.500 5.800 5.800l1.300-1.400c.4-.4 1-.6 1.600-.4l2.700.9c.7.2 1.100.8 1.100 1.500v2.500c0 1.200-1 2.100-2.100 2-8.500-.6-15-7.100-15.600-15.500 0-1.200.9-2.100 2-2.100z" />,
  'sys-sms': () => <><path opacity=".5" d="M14.500 8.700c4.300 0 7.500 2.600 7.500 6 0 1.700-.8 3.200-2.100 4.200.1.800.4 1.500.9 2.200.2.300 0 .6-.3.600-1.500-.1-2.700-.6-3.700-1.300-.7.200-1.500.2-2.300.2-4.300 0-7.600-2.500-7.600-5.900 0-3.400 3.300-6 7.600-6z" /><path d="M9.700 2.900c4.400 0 7.900 2.800 7.900 6.300s-3.500 6.300-7.900 6.300c-.8 0-1.600-.1-2.300-.3-1.100.8-2.400 1.300-3.900 1.400-.3 0-.5-.3-.3-.6.500-.7.900-1.500 1-2.400-1.400-1.100-2.300-2.700-2.300-4.400 0-3.500 3.400-6.300 7.800-6.300z" /></>,
  'sys-mail': () => <><path opacity=".7" d="M2.300 7.600v8.800c0 1.500 1.200 2.700 2.700 2.700h14c1.500 0 2.700-1.200 2.700-2.700V7.600l-8.400 5.800c-.8.600-1.800.6-2.600 0z" /><path d="M5 4.900h14c1.200 0 2.200.8 2.600 1.900l-8.900 5.400c-.4.300-1 .3-1.400 0L2.400 6.800C2.800 5.700 3.800 4.900 5 4.900z" /></>,
  'sys-camera': k => <><path d="M8.600 4h6.800c.6 0 1.100.3 1.400.8l.9 1.500h1.500c1.600 0 2.800 1.300 2.800 2.800v8.100c0 1.600-1.300 2.800-2.800 2.800H4.800C3.200 20 2 18.800 2 17.200V9.100c0-1.500 1.300-2.800 2.800-2.800h1.500l.9-1.500c.3-.5.8-.8 1.400-.8z" /><circle cx="12" cy="12.900" r="3.500" fill="none" stroke={k} strokeWidth="1.800" /></>,
  'sys-photos': k => <><rect x="2.600" y="4" width="18.800" height="16" rx="4" /><circle cx="8.300" cy="9.300" r="1.900" fill={k} /><path fill={k} d="M5 17.300l4.400-4.200c.5-.5 1.300-.5 1.800 0l1.500 1.400 2.400-2.700c.5-.6 1.400-.6 1.900 0l2.200 2.500v1.700c0 .9-.7 1.600-1.600 1.600H5.400c-.4 0-.6-.1-.4-.3z" /></>,
  'sys-maps': k => <><path d="M12 2.300c4.100 0 7.400 3.200 7.400 7.200 0 4.800-4.400 9.300-6.500 11.600-.5.5-1.300.5-1.800 0-2.100-2.300-6.500-6.800-6.500-11.600 0-4 3.300-7.200 7.400-7.200z" /><circle cx="12" cy="9.500" r="2.700" fill={k} /></>,
  'sys-calendar': k => <><rect x="3.200" y="4.600" width="17.600" height="16.200" rx="4.200" /><rect x="7" y="2.400" width="2" height="4.400" rx="1" /><rect x="15" y="2.400" width="2" height="4.400" rx="1" /><path d="M3.200 9.600h17.600" stroke={k} strokeWidth="1.300" /><g fill={k}>{[7, 11, 15].map(x => <rect key={x} x={x} y="12.300" width="2" height="2" rx=".6" />)}<rect x="7" y="16" width="2" height="2" rx=".6" /><rect x="11" y="16" width="2" height="2" rx=".6" /></g></>,
  'sys-web': k => <><circle cx="12" cy="12" r="9.300" /><path d="M2.700 12h18.600M12 2.700c5.400 5.600 5.400 13 0 18.600M12 2.700c-5.400 5.600-5.400 13 0 18.600" fill="none" stroke={k} strokeWidth="1.400" /></>,
}
/** A page with no icon of its own wears its area's. */
const OF_AREA: Record<Area, string> = { Home: 'aria', Till: 'till', Stock: 'stock', Customers: 'customers', Team: 'team', Money: 'money', Marketing: 'marketing', Warehouse: 'stock', Visa: 'sys-web', Settings: 'settings' }

export function PhoneIcon({ id, tone, size }: { id?: string; tone: Tone; size?: number }) {
  const draw = G[id ?? ''] ?? G[tone === 'Phone' ? 'sys-web' : OF_AREA[tone]], plain = tone === 'Phone'
  return (
    <svg className={'ap-i' + (plain ? ' plain' : '') + (id ? ' i-' + id.replace(/[^a-z-]/gi, '') : '')} viewBox="0 0 100 100" width={size} height={size} aria-hidden="true">
      <ellipse className="ap-under" cx="50" cy="99" rx="52" ry="19" fill={'url(#ap-u-' + tone + ')'} />
      <use className="ap-side" href="#ap-sq" y="4" fill={plain ? 'var(--tile)' : 'var(--b-' + tone + ',' + toneColor(tone) + ')'} /><use className="ap-side k" href="#ap-sq" y="4" />
      <use href="#ap-sq" fill={plain ? 'var(--tile)' : 'url(#ap-t-' + tone + ')'} />
      <use href="#ap-sq" fill="none" stroke="url(#ap-edge)" strokeWidth="1.5" transform="translate(.75 .75) scale(.985)" />
      <g className="ap-gloss" clipPath="url(#ap-in)"><ellipse className="ap-halo" cx="50" cy="54" rx="50" ry="46" fill={'url(#ap-u-' + tone + ')'} /><ellipse className="ap-foot" cx="50" cy="104" rx="62" ry="40" fill="url(#ap-foot)" /><path className="ap-dome" d="M-4-4H104V30C88 44 70 47 50 47S12 44-4 30Z" fill="url(#ap-dome)" /><use href="#ap-sq" fill="none" stroke="url(#ap-rim)" strokeWidth="4.4" /></g>
      <g className="ap-pic"><g className="ap-sh3" transform="translate(20 23.2) scale(2.5)" fill="currentColor" color="#000">{draw('#000')}</g><g transform="translate(20 20) scale(2.5)" fill="currentColor" color={plain ? 'var(--glyph)' : 'var(--g-' + tone + ',#fff)'}>{draw(plain ? 'var(--tile)' : 'var(--b-' + tone + ',' + toneColor(tone) + ')')}</g></g>
      <g className="ap-frost"><use href="#ap-band" /><path d="M1 69H99" /></g>
    </svg>
  )
}
/** The drawing alone, for a tile that is already the colour of its area. */
export function Glyph({ id, tone, size }: { id?: string; tone: Tone; size?: number }) {
  const draw = G[id ?? ''] ?? G[tone === 'Phone' ? 'sys-web' : OF_AREA[tone]]
  return <svg className="ap-g" viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">{draw(tone === 'Phone' ? 'var(--tile)' : 'var(--b-' + tone + ',' + toneColor(tone) + ')')}</svg>
}
/** Aria at work: the ring round her icon fills with the job's own steps. With no steps to count it only turns. */
export function WorkRing({ part }: { part: number | null }) {
  return <svg className="ap-ring" viewBox="-9 -9 118 118" data-turning={part === null || undefined} aria-hidden="true"><use href="#ap-sq" transform="translate(-6 -6) scale(1.12)" fill="none" stroke="#ffffff47" strokeWidth="3.600" /><path d={SQ} transform="translate(-6 -6) scale(1.12) rotate(-90 50 50)" fill="none" stroke="#ffd98f" strokeWidth="3.600" strokeLinecap="round" pathLength={100} strokeDasharray={(part === null ? 24 : Math.max(5, Math.round(part * 100))) + ' 100'} /></svg>
}
