'use client'
/**
 * M224 — the till's question outside the licence hours. Plain browser parts and no request, so it shows with no signal.
 * True = carry on. `stop` has no way on but taking the alcohol off.
 */
import type { AlcoholStop } from './alcohol'

export function askAlcoholHours(s: AlcoholStop): Promise<boolean> {
  return new Promise(done => {
    const d = document.createElement('dialog')
    d.setAttribute('aria-labelledby', 'alcohol-hours-t')
    d.style.cssText = 'max-width:420px;width:calc(100% - 32px);padding:22px;border:1px solid #d5dad6;border-radius:16px;background:#fff;color:#15201a;font:16px/1.5 system-ui,sans-serif;box-shadow:0 24px 60px rgba(0,0,0,.35)'
    const line = (tag: 'h2' | 'p', text: string, css: string) => { const e = document.createElement(tag); e.textContent = text; e.style.cssText = css; d.appendChild(e); return e }
    line('h2', s.mode === 'stop' ? 'Alcohol cannot be sold now' : 'Outside the alcohol hours', 'margin:0 0 8px;font-size:20px;font-weight:700').id = 'alcohol-hours-t'
    line('p', s.why, 'margin:0 0 8px')
    line('p', `On this sale: ${s.items.slice(0, 6).join(', ')}${s.items.length > 6 ? ` and ${s.items.length - 6} more` : ''}.${s.mode === 'stop' ? ' Take it off to carry on.' : ''}`, 'margin:0 0 18px;color:#4c5a52')
    const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:10px;flex-wrap:wrap'
    const end = (go: boolean) => { d.close(); d.remove(); done(go) }
    const button = (text: string, main: boolean, go: boolean) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.style.cssText = `flex:1;min-height:52px;min-width:140px;border-radius:12px;font:600 16px system-ui,sans-serif;cursor:pointer;border:1px solid ${main ? '#2D5240' : '#c3cbc6'};background:${main ? '#2D5240' : '#fff'};color:${main ? '#fff' : '#15201a'}`; b.onclick = () => end(go); row.appendChild(b); return b }
    const back = button('Go back', true, false)
    if (s.mode === 'warn') button('Sell it anyway', false, true)
    d.appendChild(row)
    d.addEventListener('cancel', e => { e.preventDefault(); end(false) })
    document.body.appendChild(d)
    d.showModal(); back.focus()
  })
}
