/**
 * ARIA-LIVE-1 — the Today screen: the owner's real jobs, done with Aria. Browser only; TodayScreen.tsx mounts it.
 * The page is built here rather than in React because the character and the page move together, frame by frame.
 * Everything that came from the shop goes through esc() before it is put on the page.
 * A save never waits for an animation, and an animation never says something worked before the server has said so.
 */
import { loadJson } from '@/lib/ui/load-json'
import { saveFetch } from '@/lib/api/save-fetch'
import type { Aria } from './character'
import { APRONS, CHARACTERS, isCast, createAria, DRESS_KEY, FURS, readDress, saveDress, type Dress, type Hat, type Who } from './character'
import type { Find, Finds, Fix } from './find-types'
import { setNeeds } from './needs'
import { addLater, draftFix, readLater, runFix } from './fix-run'
import { SWITCHES } from './switches'
import { afterDiscount, lastsFor, money, PRACTICE, PRACTICE_DAY, PRACTICE_MEMORY, startQty, type Day, type Memory, type Pack, type PickItem, type PickShift, type SwitchKey } from './pack'

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const cl = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v))
type View = 'find' | 'pick' | 'home' | 'stock' | 'shift' | 'price' | 'day' | 'keep' | 'sws' | 'dress'
type Job = 'stock' | 'shift' | 'price'
const JOBS: Job[] = ['stock', 'shift', 'price'], BG: Record<Job, string> = { stock: '#ffdf9f', shift: '#ffc6b0', price: '#c5e5d2' }, ICON = { stock: 'milk', shift: 'clock', price: 'bread' } as const
const FACES = ['#3b9a6b', '#4c7fc0', '#b0567f', '#c9803a', '#6b62b5', '#3f8f9a']
const arrow = '<svg viewBox="0 0 18 18"><path d="M6 3l6 6-6 6" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>', tk = '<svg viewBox="0 0 18 18"><path d="m3 9.500 4 4 8-9" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const hourName = (h: number) => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`
const send = async (url: string, method: string, body?: unknown): Promise<{ ok: boolean; j: Record<string, unknown> }> => {
  const r = await saveFetch(url, { inline: true, method, ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })
  return { ok: r.ok, j: (await r.json().catch(() => ({}))) as Record<string, unknown> }
}
const why = (j: Record<string, unknown>) => typeof j.error === 'string' && j.error.length < 160 ? j.error : 'That didn’t go through. Try again.'

export interface TodayOptions { /** Leave the screen. */ onExit: () => void; practice?: boolean; start?: string; keepDetail?: boolean; onLost?: () => void; /** Go straight to one job. */ begin?: { job: Job; id?: string }; /** Shown inside another page: Ask is one of the tabs, and links open there. */ onAsk?: () => void; onOpen?: (route: string, name: string) => void }
export function mountToday(app: HTMLElement, opt: TodayOptions): () => void {
  app.innerHTML = `<div class="al-head"><h1></h1><p></p></div>
 <button class="al-exit" aria-label="Back to the dashboard"><svg viewBox="0 0 20 20" fill="none" stroke="#17342a" stroke-width="2.4" stroke-linecap="round"><path d="M5 5l10 10M15 5L5 15"/></svg></button>
 <button class="al-snd" aria-pressed="false" aria-label="Sound"><svg viewBox="0 0 24 24" fill="none" stroke="#17342a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9Z" fill="#17342a"/><path class="on" d="M17 8a6 6 0 0 1 0 8"/><path class="off" d="m17 9 5 6m0-6-5 6"/></svg></button>
 <div class="al-pill" role="status"><i></i><span></span></div>
 <section class="al-sheet" data-p="sheet"><div class="al-body"></div></section>
 <nav class="al-nav" data-p="nav"><div class="al-glide"></div><button data-v="home">Today</button><button data-v="keep">Memory</button><button data-v="sws">Switches</button>${opt.onAsk ? '<button data-ask>Ask</button>' : ''}</nav>
 <div class="al-toast" role="status"><span></span><button>Undo</button></div>`
  const $ = <E extends HTMLElement = HTMLElement>(s: string) => app.querySelector<E>(s)!, body = $('.al-body'), head = $('.al-head'), sheet = $('.al-sheet'), pill = $('.al-pill')
  const hour = Number(new Intl.DateTimeFormat('en-AU', { hour: 'numeric', hourCycle: 'h23' }).format(new Date()))
  let view: View = 'home', gone = false, pack: Pack | null = null, failed = false, day: Day | null = null, mem: Memory[] | null = null, on: Record<SwitchKey, boolean> | null = null, practice = !!opt.practice
  const done: Record<Job, [string, string] | null> = { stock: null, shift: null, price: null }
  // What the owner picked for themselves. It stands in for the urgent job until they are back on the first screen.
  let chosen: Partial<Pick<Pack, Job>> = {}, kind: Job = 'stock', items: PickItem[] | null = null, when: PickShift | null = null, slot = { date: '', start: '', end: '' }, lost = false, find = ''
  const J = { get stock() { return (chosen.stock ?? pack!.stock)! }, get shift() { return (chosen.shift ?? pack!.shift)! }, get price() { return (chosen.price ?? pack!.price)! } }
  let finds: Find[] = [], read_ = false, one: Find | null = null, draft: string | null = null, later_ = readLater()
  let qty = 0, off = 0, supplier: string | null = null, waiting = ''
  const a: Aria = createAria({ stage: app, icons: true, keepDetail: opt.keepDetail, onLost: opt.onLost, home: () => sheet, size: () => (view === 'sws' ? 38 : view === 'dress' ? 74 : view === 'home' ? 47 : 42),
    ledges: () => [...app.querySelectorAll<HTMLElement>('[data-p]')].concat(pill.classList.contains('on') ? [pill] : []),
    usable: (el, r, s) => r.t < s.H - 62 + (el.dataset.p === 'nav' ? 62 : 0) && (!body.contains(el) || r.t > a.rect(sheet).t - 6) && (el !== pill || pill.classList.contains('on')) })
  const { act, jump, walk, say, pose, wait, burst, rect, beep, T, scene, fx, M, std, crate, A, Q, PV, still } = a, IC = a.icons!
  const late = new Set<number>(), later = (f: () => void, ms: number) => { const t = window.setTimeout(() => { late.delete(t); if (!gone) f() }, ms); late.add(t); return t }

  // ── What there is to do ──
  const name = () => ({ stock: J.stock?.name ?? '', price: J.price?.name ?? '' })
  const todo = () => (pack ? JOBS.filter(k => pack![k] && !done[k]) : [])
  async function load() {
    failed = false; for (const k of JOBS) done[k] = null
    if (practice) { pack = PRACTICE; day = PRACTICE_DAY; mem = PRACTICE_MEMORY.slice(); on = Object.fromEntries(SWITCHES.map(s => [s.key, false])) as Record<SwitchKey, boolean>; settle(); return }
    pack = null; day = null; mem = null; on = null; void readFinds()
    try { pack = await loadJson<Pack>('/api/aria-live', { what: 'today' }) } catch { failed = true }
    if (!gone) settle()
  }
  function settle() { S.forEach(s => { s.p = +(on?.[s.key] ?? false); s.to = !!s.p }); off = 0; supplier = pack?.stock?.supplier?.id ?? null; qty = pack?.stock ? startQty(pack.stock) : 0 }

  async function readFinds() { try { finds = (await loadJson<Finds>('/api/aria-live/finds', { what: 'what needs you' })).finds; read_ = true; setNeeds(finds, later_); if (view === 'home' && !gone && pack) { const at = body.scrollTop; draw(); heading(); body.scrollTop = at } } catch { finds = [] } }
  /** What the three cards above already say is not said twice. */
  const extra = () => (practice ? [] : finds.filter(f => !later_.has(f.id) && !onCards().includes(f.id)))
  /** What a card above already shows. */
  const onCards = () => ['low:' + pack?.stock?.product_id, 'shift:' + pack?.shift?.id, 'price:' + pack?.price?.product_id, 'decisions']
  /** The same number as everywhere else, less what was just done here. */
  const needCount = () => { const did = [done.stock && 'low:' + pack?.stock?.product_id, done.shift && 'shift:' + pack?.shift?.id, done.price && 'price:' + pack?.price?.product_id]; return !practice && read_ ? finds.filter(f => !later_.has(f.id) && !did.includes(f.id)).length : todo().length + (pack?.waiting ? 1 : 0) + extra().length }
  const calm: Record<Job, [string, string]> = { stock: ['Order something', 'Nothing is about to run out. Pick anything'], shift: ['Put someone on', 'No empty shifts this week. Add one'], price: ['Mark something down', 'Nothing is going out of date. Pick anything'] }
  function card(k: Job): string {
    const j = pack![k], d = done[k]
    const [t, s] = d ?? (j ? k === 'stock' ? [`${esc(J.stock.name)} ${J.stock.on_hand <= 0 ? 'has run out' : 'is running out'}`, `${esc(Math.max(0, J.stock.on_hand))} left, about ${esc(+J.stock.per_day.toFixed(1))} go each day`] : k === 'shift' ? [esc(J.shift.title), `Someone needed ${esc(J.shift.when.split(', ')[1] ?? '')}`] : [`${esc(J.price.on_hand)} × ${esc(J.price.name)} left`, `${esc(J.price.why)}. About ${esc(+J.price.per_day.toFixed(1))} sell in a day`]
      : pack!.unread.includes(k) ? ['I couldn’t check this just now', 'Tap to try again'] : calm[k])
    const quiet = !!d || !j
    return `<button class="job ${quiet ? 'ok' : ''}" data-p data-j="${k}" style="background:${quiet ? '#e6f2ea' : BG[k]}"><img src="${IC[ICON[k]]}" alt=""><span><b>${t}</b><small>${s}</small></span><em>${d ? tk : arrow}</em></button>`
  }
  const title = (): [string, string] => {
    const today = new Date().toLocaleDateString('en-AU', { weekday: 'long' }), n = needCount()
    switch (view) {
      case 'home': return [practice ? 'Friday' : today, !pack ? failed ? 'I can’t reach the shop right now' : 'Having a look around the shop' : n ? `${n} ${n === 1 ? 'thing needs' : 'things need'} you` : pack.unread.length ? 'I couldn’t check everything' : 'All sorted. Go have a coffee.']
      case 'stock': return [name().stock, 'Slide it. I’ll do the lifting.']
      case 'shift': return ['Fill the shift', 'Pick someone and I’ll carry them over.']
      case 'find': return [one?.title ?? '', '']
      case 'pick': return kind === 'stock' ? ['Order stock', 'Pick anything. I’ll write it up.'] : kind === 'price' ? ['Mark it down', 'What are we moving?'] : ['Put someone on', 'When do you need them?']
      case 'price': return [name().price, 'Pick a discount and I’ll stamp it.']
      case 'day': return [day ? '$' + Math.round(day.total).toLocaleString('en-AU') : '…', day ? (day.hours.length ? 'so far today. Tap any hour.' : 'so far today') : 'Adding it up']
      case 'keep': return ['I remember', mem?.length ? 'Tap one to see where it came from' : '']
      case 'dress': return ['Change me', 'Go on, I’ll be anyone.']
      case 'sws': return ['Switches', 'Tap one and watch your head']
    }
  }
  const dress = (): Dress => { try { return readDress(localStorage.getItem(DRESS_KEY)) } catch { return worn } }; let worn: Dress = readDress(null)
  const bar = (t = '') => `<div class="bar"><button class="bk">Back</button><b>${esc(t)}</b></div>`
  const prac = () => (practice ? '<div class="al-prac"><span>Practice day. Nothing is saved or sent.</span><button data-real>Back to my shop</button></div>' : '')
  const rows = () => { const l = items!.filter(i => i.name.toLowerCase().includes(find.trim().toLowerCase())); return l.length ? l.slice(0, 40).map(i => `<button class="al-row" data-p data-pk="${esc(i.id)}"><b>${esc(i.name)}</b><small>${[i.price != null ? money(i.price) : '', i.on_hand == null ? '' : `${esc(Math.max(0, +i.on_hand.toFixed(2)))} on hand`, i.per_day > 0 ? `about ${esc(+i.per_day.toFixed(1))} go each day` : ''].filter(Boolean).join(', ')}</small></button>`).join('') + (l.length > 40 ? `<p class="note">${l.length - 40} more. Type a name to find one.</p>` : '') : '<p>Nothing by that name.</p>' }
  const other = (t: string) => (practice ? '' : `<button class="lnk other" style="margin-top:12px">${t}</button>`)
  function page(): string {
    if (view === 'keep') return prac() + (mem === null ? '<p>One moment…</p>' : mem.length ? mem.slice(0, 30).map(m => `<div class="mem" data-p><button aria-expanded="false" data-m="${esc(m.id)}">${esc(m.text)}</button><div><p>${esc(m.from)}<button data-f="${esc(m.id)}">Forget it</button></p></div></div>`).join('') + (mem.length > 30 ? `<a class="lnk" href="/dashboard/aria/memory">See all ${mem.length}</a>` : '') : '<p>Nothing yet. I write things down as we talk.</p>')
    if (view === 'sws') return prac() + `<div class="bar" style="margin-bottom:46px"><span class="cnt"></span><button class="go all"></button></div><div class="sws">${S.map((s, i) => `<button class="sw10" data-p role="switch" aria-checked="${s.to}" data-s="${i}" style="background:${s.bg};color:${s.fg || '#17342a'}"><svg viewBox="0 0 160 96" aria-hidden="true"></svg><b>${s.set}</b></button>`).join('')}</div>`
    if (view === 'day') { const top = Math.max(1, ...(day?.hours ?? []).map(h => h.total)); return prac() + bar(day?.typical == null ? '' : day.total >= day.typical ? `${money(day.total - day.typical).replace('.00', '')} ahead of a usual ${day.weekday}` : `${money(day.typical - day.total).replace('.00', '')} behind a usual ${day.weekday}`) + (day?.hours.length ? `<div class="al-bars">${day.hours.map((h, i) => `<button data-p data-b="${i}" class="${h.total === top ? 'top' : ''}" style="--h:${Math.max(9, h.total / top * 92)};animation-delay:${i * 60}ms" aria-label="${money(h.total)} at ${hourName(h.h)}"><span>${h.h % 12 || 12}</span></button>`).join('')}</div>` : day ? '<p>No sales yet today. The bars build up as you sell.</p>' : '<p>One moment…</p>') }
    if (view === 'dress') { const d = dress(), dot = (c: number[]) => `rgb(${c.map(v => Math.round(v * 255)).join(',')})`; return prac() + bar() + `<div class="whos">${CHARACTERS.map(c => `<button data-dress="who" data-v="${c.id}" aria-pressed="${d.who === c.id}"><img src="/aria-live/${c.id}.webp" alt="" width="72" height="72"><b>${c.name}</b></button>`).join('')}</div><div class="worn"${isCast(d.who) ? ' hidden' : ''}><p class="dl">Colour</p><div class="dots">${(Object.keys(FURS) as Array<Dress['fur']>).map(k => `<button data-dress="fur" data-v="${k}" aria-label="${k}" aria-pressed="${d.fur === k}" style="--c:${dot(FURS[k][1])};--c2:${dot(FURS[k][0])}"></button>`).join('')}</div><p class="dl">Apron</p><div class="dots">${(Object.keys(APRONS) as Array<Dress['apron']>).map(k => `<button data-dress="apron" data-v="${k}" aria-label="${k} apron" aria-pressed="${d.apron === k}" style="--c:${APRONS[k][1]};--c2:${APRONS[k][0]}"></button>`).join('')}</div><p class="dl">Hat</p><div class="three four">${([['none', 'None'], ['cap', 'Cap'], ['beanie', 'Beanie'], ['straw', 'Straw']] as Array<[Hat, string]>).map(([k, n]) => `<button data-dress="hat" data-v="${k}" aria-pressed="${d.hat === k}">${n}</button>`).join('')}</div></div><p class="note">The same one everywhere on this device. You can also change it in Settings.</p>` }
    if (!pack) return failed ? '<p>I couldn’t reach your shop. Check the internet, then try again.</p><button class="big again">Try again</button>' : '<div class="job" data-p style="background:#eef5f0"></div>'.repeat(3)
    if (view === 'find') return bar() + `<div class="floor" data-p="floor"><img class="al-it" data-p src="${IC[one!.icon]}" alt=""></div><p class="why">${esc(one!.why)}</p>${one!.fixes.map((f, i) => (f.type === 'ask' ? `<div class="al-times one"><label>${esc(f.ask)}<input class="al-a" type="${f.input === 'time' ? 'time' : 'text'}" ${f.input === 'money' ? 'inputmode="decimal" placeholder="0.00"' : ''} value="${esc(f.value)}"></label></div>` : f.type === 'write' && draft !== null ? `<textarea class="al-d" rows="6" aria-label="The reply">${esc(draft)}</textarea>` : '') + `<button class="${i ? 'lnk alt' : 'big'}" data-x="${i}">${f.type === 'write' && draft !== null ? 'Save the reply' : esc(f.label)}</button>`).join('')}${one!.fixes.map(f => (f.type === 'tap' && f.tells ? `<p class="note">${esc(f.tells)}</p>` : '')).join('')}<button class="lnk nope" style="margin-top:12px">Not today</button>`
    if (view === 'pick') return bar() + (lost ? '<p>I couldn’t read that just now.</p><button class="big retry">Try again</button>'
      : kind === 'shift' ? !when ? '<p>One moment…</p>' : !when.team ? '<p>There is nobody on your team yet. Add them and I can put them on.</p><a class="lnk" href="/dashboard/staff">Add your team</a>'
        : `<p class="dl">Which day?</p><div class="sup">${when.days.map(d => `<button data-day="${d.ymd}" aria-pressed="${d.ymd === slot.date}">${d.label}</button>`).join('')}</div><div class="al-times"><label>Start<input type="time" data-t="start" value="${slot.start}" step="900"></label><label>Finish<input type="time" data-t="end" value="${slot.end}" step="900"></label></div><button class="big free">See who’s free</button>`
        : !items ? '<p>One moment…</p>' : items.length ? `<input class="al-find" type="search" placeholder="Find an item" aria-label="Find an item" value="${esc(find)}"><div class="al-list">${rows()}</div>` : kind === 'stock' ? '<p>There is nothing to order yet. Add products with stock tracking and they show up here.</p>' : '<p>There is nothing to mark down. Everything with a price already has an offer on it.</p>')
    if (view === 'stock') return prac() + bar(J.stock.supplier?.name ?? '') + `<div class="floor" data-p="floor"></div><div class="r"><h2 class="n"></h2><b class="c"></b></div><p class="cv"></p><input class="al-q" type="range" min="${J.stock.step}" max="${J.stock.step * 6}" step="${J.stock.step}" value="${qty}" aria-label="How many to order">`
      + (J.stock.supplier ? '' : J.stock.suppliers.length ? `<p style="margin-top:4px">Who do you buy it from?</p><div class="sup">${J.stock.suppliers.map(s => `<button data-u="${esc(s.id)}" aria-pressed="${s.id === supplier}">${esc(s.name)}</button>`).join('')}</div>` : '<p>Add a supplier first and I can order it. <a href="/dashboard/suppliers">Add a supplier</a></p>')
      + `<button class="big hold" style="margin-top:4px;touch-action:none"><i></i><span>Hold to send</span></button>${J.stock.note ? `<p class="note">Based on little history: ${esc(J.stock.note)}.</p>` : ''}${other('Order something else')}`
    if (view === 'shift') return prac() + bar(J.shift.when) + `<div class="floor" data-p="floor"><div class="al-slot">Who’s<br>in?</div></div>${J.shift.people.length ? `<div class="ppl">${J.shift.people.map((p, i) => `<button data-h="${i}" data-p><div class="face" style="background:${FACES[i % FACES.length]}">${esc(p.first[0])}</div><b>${esc(p.first)}</b><small>${esc(p.note)}</small></button>`).join('')}</div>` : '<p>There is nobody else on your team yet.</p>'}<button class="big ask" disabled>Pick someone</button>${practice ? '' : '<p class="note"><a href="/dashboard/staff/roster">See the whole roster</a></p>'}${other('A different shift')}`
    if (view === 'price') return prac() + bar(J.price.cost != null ? `Costs you ${money(J.price.cost)} each` : '') + `<div class="floor" data-p="floor"><div class="al-tick" data-p>${esc(J.price.name).slice(0, 22)}<b class="pr">${money(J.price.price)}</b><s class="was"></s></div></div><div class="three">${[10, 20, 30].map(o => `<button data-o="${o}" aria-pressed="false">${o}% off</button>`).join('')}</div><button class="big put" disabled>Pick a discount</button><p class="note">It comes off at the till by itself and stops at midnight.</p>${other('Mark down something else')}`
    const none = !practice && !todo().length && !pack.waiting
    const more = extra().map(f => `<button class="job" data-p data-fi="${esc(f.id)}" style="background:${f.weight >= 60 ? '#ffe3d6' : '#f3efe2'}"><img src="${IC[f.icon]}" alt=""><span><b>${esc(f.title)}</b><small>${esc(f.why)}</small></span><em>${arrow}</em></button>`).join('')
    return prac() + JOBS.map(card).join('') + (pack.waiting ? `<button class="job" data-p data-w style="background:#d9e2f7"><i class="q" style="font-style:normal">${pack.waiting > 99 ? '99+' : pack.waiting}</i><span><b>${pack.waiting === 1 ? 'One decision is' : 'Decisions are'} waiting</b><small>I need your yes or no</small></span><em>${arrow}</em></button>` : '') + (more ? '<p class="dl" style="margin-top:16px">I also found</p>' + more : '')
      + `<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="lnk day">How’s today going?</button>${practice ? (todo().length ? '' : '<button class="lnk redo">Start again</button>') : `<button class="lnk try">${none ? 'Show me what you do' : 'Practice day'}</button>`}<button class="lnk wear">Change my look</button></div>`
  }

  // ── Moving between screens ──
  const TOP: Record<View, number> = { home: .43, stock: .27, shift: .27, price: .3, pick: .24, find: .3, day: .3, keep: .4, sws: .3, dress: .46 }
  let tok = 0, crates: Array<{ y: number; v: number; s: number; k?: number; gone?: number }> = []
  const heading = () => { const k = ++tok; head.classList.add('sw'); later(() => { if (k !== tok) return; const [t, s] = title(); head.querySelector('h1')!.textContent = t; head.querySelector('p')!.textContent = s; head.classList.remove('sw') }, 200) }
  function draw() { body.innerHTML = page(); if (view === 'sws') { S.forEach((_, i) => paint(i)); count() } if (view === 'stock' && pack) stockUI() }
  const drop = () => { a.carry?.remove(); a.carry = null }
  function go(v: View, then?: () => Promise<void>) {
    view = v; if (v === 'home') chosen = {}; if (v === 'stock') { qty = startQty(J.stock); supplier = J.stock.supplier?.id ?? null } a.hush(); a.hold(null); drop(); a.shake = 0; crates.forEach(c => { c.gone = 1 }); crates = []; sheet.style.top = TOP[v] * 100 + '%'; pill.style.visibility = v === 'home' ? 'visible' : 'hidden'
    const tab = v === 'keep' || v === 'sws' ? v : 'home'
    app.querySelectorAll<HTMLElement>('.al-nav button').forEach((b, i) => { const is = b.dataset.v === tab; if (is) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); if (is) $('.al-glide').style.transform = `translateX(${i * 100}%)` })
    heading(); body.classList.add('sw')
    // The page is drawn even when something else interrupts her.
    later(() => { body.scrollTop = 0; draw(); body.classList.remove('sw') }, still ? 0 : 210)
    act(async () => { pose({ aL: 2.4, aR: 2.4, mouth: 1 }, 'wow'); jump(sheet, .8, { h: 110, flip: true }).catch(() => {}); await wait(still ? 60 : 830); pose({}, 'open'); await (then ?? hello[v])() })
    if (v === 'keep' && !mem) void readMem()
    if (v === 'sws' && !on) void readSw()
    if (v === 'day' && !practice) void readDay()
    if (v === 'pick') void readPick()
  }
  const redraw = (v: View) => { if (view === v && !gone) { draw(); heading() } }
  async function readMem() { try { const r = await loadJson<{ memories: Array<{ id: string; content: string; source_type: string | null; created_at: string | null }>; read_error?: boolean }>('/api/aria/memory', { what: 'what I remember' }); if (r.read_error) throw new Error(); mem = r.memories.map(m => ({ id: m.id, text: m.content, from: fromWhere(m.source_type) + (m.created_at ? ', ' + new Date(m.created_at).toLocaleDateString('en-AU', { day: 'numeric', month: 'long' }) : '') + '.' })); redraw('keep') } catch { if (view === 'keep') { body.innerHTML = '<p>I couldn’t read my notes just now.</p><button class="big retry">Try again</button>' } } }
  const fromWhere = (s: string | null) => ({ manual: 'You wrote this down', conversation: 'From a chat with you', signal: 'I noticed this in your shop', onboarding: 'You told me when we started' })[s ?? ''] ?? 'I picked this up along the way'
  async function readSw() { try { on = (await loadJson<{ switches: Record<SwitchKey, boolean> }>('/api/aria-live/switches', { what: 'your switches' })).switches; S.forEach(s => { s.to = on![s.key]; roll(s) }); if (view === 'sws') { app.querySelectorAll('[data-s]').forEach((b, i) => b.setAttribute('aria-checked', String(S[i].to))); count() } } catch { if (view === 'sws') body.innerHTML = '<p>I couldn’t read your switches just now.</p><button class="big retry">Try again</button>' } }
  async function readDay() { try { day = await loadJson<Day>('/api/aria-live?day=1', { what: 'today’s sales' }); redraw('day'); if (view === 'day') act(hello.day) } catch { if (view === 'day') body.innerHTML = bar() + '<p>I couldn’t read today’s sales just now.</p><button class="big retry">Try again</button>' } }

  async function readPick() {
    const k = kind; lost = false
    try { if (k === 'shift') { when = await loadJson<PickShift>('/api/aria-live/pick?of=shift', { what: 'your roster' }); if (!slot.date) slot = { date: when.days[1].ymd, start: when.start, end: when.end } } else items = (await loadJson<{ items: PickItem[] }>('/api/aria-live/pick?of=' + k, { what: 'your items' })).items } catch { lost = true }
    if (k === kind) { redraw('pick'); if (view === 'pick') act(hello.pick) }
  }
  /** The card says what was just done, unless an urgent one of the same kind is still waiting: that one stays on top. */
  const mine = (k: Job) => !(chosen[k] && pack![k] && !done[k])
  const choose_ = (k: Job) => { kind = k; items = null; when = null; find = ''; lost = false; go('pick') }
  /** One item or one stretch of hours, made ready. Then it is the same scene as an urgent one. */
  async function take(q: string, b: HTMLButtonElement) {
    const k = kind; b.disabled = true; act(async () => { await jump(b, .8, { h: 70 }); a.hold('lens'); pose({}, 'keen'); say(k === 'shift' ? 'Let me ask around.' : 'Good pick. One moment.', 2600); await wait(6000) })
    const r = await saveFetch(`/api/aria-live/pick?of=${k}&${q}`, { inline: true }), j = await r.json().catch(() => ({})) as Record<string, unknown>
    if (gone || view !== 'pick' || k !== kind) return
    if (!r.ok) { b.disabled = false; act(async () => { a.hold('box'); pose({ lean: .1 }, 'sad'); say(why(j), 5000); await wait(3200); a.hold(null); pose({}, 'open') }); return }
    chosen = { [k]: j } as typeof chosen; go(k)
  }

  async function fix(i: number, b: HTMLButtonElement) {
    const f: Fix = one!.fixes[i], was = b.textContent
    if (f.type === 'scene') { kind = f.job; if (f.id) { view = 'pick'; await take('id=' + encodeURIComponent(f.id), b) } else if (pack![f.job]) go(f.job); else choose_(f.job); return }
    if (f.type === 'open') { if (opt.onOpen) opt.onOpen(f.href, one!.title); else window.location.assign(f.href); return }
    if (f.type === 'call') { window.location.href = 'tel:' + f.tel.replace(/[^\d+]/g, ''); return }
    b.disabled = true; b.textContent = 'One moment'; act(async () => { a.hold('lens'); pose({ lean: .08 }, 'keen'); await jump(app.querySelector<HTMLElement>('.al-it') ?? fl(), .5); for (;;) { await wait(500); PV.sq += 2 } })
    const first_ = f.type === 'write' && draft === null, r = first_ ? await draftFix(f as Extract<Fix, { type: 'write' }>) : await runFix(f, f.type === 'write' ? $<HTMLTextAreaElement>('.al-d').value : app.querySelector<HTMLInputElement>('.al-a')?.value ?? '')
    if (gone || view !== 'find') return
    if (!r.ok) { b.disabled = false; b.textContent = was; act(async () => { a.hold('box'); pose({ lean: .1 }, 'sad'); say(r.words, 5000); await jump(fl(), .22); await wait(2800); a.hold(null); pose({}, 'open') }); return }
    if (first_) { draft = r.words; draw(); act(async () => { a.hold(null); await jump(fl(), .22); say('Have a read. Change anything.', 3000); await wait(600); pose({}, 'open') }); return }
    b.textContent = 'Done'; finds = finds.filter(x => x !== one); setNeeds(finds, later_)
    act(async () => { a.hold(null); const it = app.querySelector<HTMLElement>('.al-it'); if (it) { pose({ aL: 2.8, aR: 2.8 }, 'wow'); await jump(it, .5, { h: 130, flip: true }); it.classList.add('ok'); burst('#4bbf86', A.x, A.y, 10); beep(600, 1100, .14); await jump(fl(), .24) } pose({ aL: 2.8, aR: 2.8, mouth: 1 }, 'happy'); burst('coin', A.x, A.y - 80, 8); say(r.words, 2600); await wait(1700); const n = extra()[0]; if (n) openFind(n); else go('home') })
  }
  const openFind = (f: Find) => { one = f; draft = null; go('find') }

  const fl = () => app.querySelector<HTMLElement>('.floor') ?? sheet
  const hello: Record<View, () => Promise<void>> = {
    home: async () => {
      if (!pack) { if (failed) { a.hold('box'); pose({}, 'sad'); say('The line’s gone quiet.') } else { a.hold('lens'); say('One moment…') } return }
      const next = todo()[0]
      const big = extra()[0]; if (!next && !pack.waiting && big) { const e = $(`[data-fi]`); e.scrollIntoView({ block: 'nearest' }); await jump(e, .8); pose({ aL: 1.2, mouth: .7 }); say('I found something.'); await wait(1400); pose({}, 'open'); return }
      if (next) { await jump($(`[data-j="${next}"]`), .8); pose({ aL: 1.2, mouth: .7 }); say({ stock: 'This one first. It’s urgent.', shift: 'Now, who covers this?', price: 'These won’t keep.' }[next]); await wait(1500); a.hold('clipboard'); pose({}, 'keen'); await wait(1600); pose({}, 'open'); return }
      if (pack.waiting) { const w = $('[data-w]'); w.scrollIntoView({ block: 'nearest' }); await jump(w, .8); a.hold('clipboard'); say('I need a yes or no from you.'); await wait(1400); return }
      if (pack.unread.length) { a.hold('box'); pose({}, 'sad'); say('Some of it I couldn’t check.'); return }
      say(practice || JOBS.some(k => done[k]) ? 'We did it!' : 'Nothing’s urgent. Shall we get ahead?')
      for (let i = 0; i < 3; i++) { pose({ aL: 2.7, aR: 2.7, mouth: 1 }, 'happy'); burst('coin', A.x, A.y - 80, 5); await jump(sheet, i % 2 ? .8 : .62, { flip: i === 1 }) }
      a.hold(hour >= 19 || hour < 5 ? 'lantern' : 'cup'); pose({ sit: 1 }, 'happy'); await wait(4000); pose({}, 'open')
    },
    find: async () => { await jump(fl(), .22); pose({ aR: 1.3 }, 'keen'); say(one!.weight >= 60 ? 'This one won’t wait.' : 'I can sort this.'); await wait(1500); pose({}, 'open') },
    pick: async () => { await jump(sheet, .74); pose({ aR: 1.3 }); say(kind === 'shift' ? 'Pick a day and the hours.' : 'Which one?'); await wait(1300); pose({}) },
    stock: async () => { await jump(fl(), .2); const b = J.stock.basis; say(b === 'none' ? 'How many? I don’t know how fast it sells yet.' : b === 'week' ? `${startQty(J.stock)} would do about a week.` : `I’d get ${startQty(J.stock)}. Slide to change it.`, 3600) },
    shift: async () => { await jump(fl(), .22); const p = J.shift.people, best = p.find(x => !x.busy && !x.over); say(best ? `${best.first}’s the easy one.` : p.length ? 'Nobody’s an easy yes here.' : 'It’s just you and me.') },
    price: async () => { await jump(fl(), .2); say('How hard do I hit it?') },
    day: async () => { const b = [...app.querySelectorAll<HTMLElement>('.al-bars button')]; if (!day || !b.length) return; const top = day.hours.reduce((m, h, i) => (h.total > day!.hours[m].total ? i : m), 0); for (const e of b.slice(Math.max(0, top - 4), top + 1)) await jump(e, .5, { h: 46 }); burst('coin', A.x, A.y - 80, 8); pose({ aL: 2.7, aR: 2.7, mouth: 1 }, 'happy'); say(`${hourName(day.hours[top].h)} was the best, ${money(day.hours[top].total).replace('.00', '')}.`); await wait(1600); pose({}, 'open') },
    keep: async () => { const e = app.querySelector<HTMLElement>('.mem'); if (e) { await jump(e, .82); pose({ aR: 1.3 }); say('I wrote these down for you.'); await wait(1300); pose({}) } },
    dress: async () => { await jump(sheet, .5); say('Pick something nice.') },
    sws: async () => { const e = app.querySelector<HTMLElement>('.sw10'); if (e) await jump(e, .7); say('Pick one. I’ll stomp it.') },
  }

  // ── Stock: slide the amount and the crates really pile up ──
  const SPOT = [[0, 0], [1, 0], [2, 0], [.5, 1], [1.5, 1], [1, 2]]
  function stack(n: number) {
    while (crates.length > n) crates.pop()!.gone = 1
    while (crates.length < n) {
      const i = crates.length, m = crate(String(J.stock.step)); scene.add(m); m.rotation.set(.32, .5 + Math.random() * .12, 0)
      const c: (typeof crates)[number] = { y: -260, v: 0, s: 1 }; crates.push(c)
      fx.push(dt => { const f = app.querySelector('.floor'); if (!f || c.gone) { c.s -= dt * 6; if (c.s <= 0) { scene.remove(m); return 0 } } else { const r = rect(f); c.v += 1900 * dt; c.y += c.v * dt; if (c.y > 0) { c.y = 0; if (c.v > 160) { beep(120, 70, .07, .1, 'triangle'); c.v *= -.28; PV.sq += .8 } else c.v = 0 } const k = cl(r.w / 340, .75, 1); c.k = k; const over = crates.length === 6 && !still ? Math.sin(a.now * 5) * SPOT[i][1] * 2.5 : 0; m.position.set(r.l + r.w * .5 + SPOT[i][0] * 52 * k + over, -(r.b - 46 - SPOT[i][1] * 41 * k + c.y), -100 + i) } m.scale.setScalar(cl(c.s) * (c.k || 1)); return 1 })
    }
  }
  function stockUI() {
    const j = J.stock, q = $<HTMLInputElement>('.al-q'), start = startQty(j); let first = true
    const words = () => { const l = lastsFor(j, qty, pack!.weekday); $('.n').textContent = `${qty} to order`; $('.c').textContent = j.unit_cost != null ? money(qty * j.unit_cost) : 'Cost not recorded'; $('.cv').textContent = l?.words ?? ''; q.style.setProperty('--v', (qty / j.step - 1) / 5 * 100 + '%'); q.setAttribute('aria-valuetext', `${qty}. ${l?.words ?? ''}`) }
    const up = () => {
      qty = +q.value; words(); stack(qty / j.step); const n = qty / j.step
      if (!first) act(async () => { if (A.plat !== fl()) await jump(fl(), .2); const e = qty === start && j.basis !== 'none' ? ['happy', 'Perfect.'] : n === 6 ? ['wow', 'Too many! It’s wobbling!'] : n === 1 ? ['wow', 'Is that all?'] : null; pose({ aL: 2.5, aR: 2.5, mouth: 1 }, (e?.[0] ?? 'open') as 'happy'); if (e) say(e[1], 1700); await jump(fl(), .2, { h: 34 }); await wait(700); pose({}, 'open') })
      first = false
    }
    q.oninput = up; words(); later(() => { if (q.isConnected) up() }, still ? 0 : 500)
    const b = $<HTMLButtonElement>('.hold'), f = b.querySelector<HTMLElement>('i')!, l = b.querySelector('span')!; let down = false, p = 0, running = false, t0 = 0
    const idleWords = () => (supplier ? 'Hold to send' : 'Pick a supplier first'); b.disabled = !supplier; l.textContent = idleWords()
    const loop = (n: number) => { const dt = (n - t0) / 1000; t0 = n; p = cl(p + (down ? dt / 1.1 : -dt * 2.2)); a.shake = p; Q.crouch = p * 1.3; f.style.transform = `scaleX(${p})`; l.textContent = p > .6 ? 'Almost' : down ? 'Keep holding' : idleWords(); if (p >= 1) { running = false; a.shake = 0; Q.crouch = 0; void order(b, l, f, () => { p = 0; down = false; f.style.transform = 'scaleX(0)'; l.textContent = idleWords() }); return } if ((down || p > 0) && b.isConnected) requestAnimationFrame(loop); else { running = false; a.shake = 0; Q.crouch = 0 } }
    const s = (e: Event) => { e.preventDefault(); if ((e as KeyboardEvent).repeat || b.disabled) return; down = true; a.wake(); a.cancel(); a.busy = true; if (A.mode === 'stand') pose({ aL: 2, aR: 2 }, 'happy'); beep(200, 700, 1, .03); if (!running && p < 1) { running = true; t0 = performance.now(); requestAnimationFrame(loop) } }
    const x = () => { if (!down) return; down = false; if (p < 1) { pose({}, 'open'); a.busy = false } }
    b.onpointerdown = e => { b.setPointerCapture(e.pointerId); s(e) }; b.onpointerup = b.onpointercancel = x; b.oncontextmenu = e => e.preventDefault(); b.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') s(e) }; b.onkeyup = x
  }
  /** Held all the way: sent first, then acted out. */
  async function order(b: HTMLButtonElement, l: Element, f: HTMLElement, undo: () => void) {
    const j = J.stock, sent = qty; b.disabled = true; l.textContent = 'Sending'
    let r = { ok: true, j: { sent: true, supplier: j.supplier?.name ?? 'the supplier' } as Record<string, unknown> }
    if (!practice) r = await send('/api/aria-live', 'POST', { product_id: j.product_id, supplier_id: supplier, quantity: sent })
    if (gone) return
    if (!r.ok) { b.disabled = false; undo(); act(async () => { a.hold('box'); pose({ lean: .1 }, 'sad'); say(why(r.j), 5000); await wait(3200); a.hold(null); pose({}, 'open') }); return }
    navigator.vibrate?.(30); f.style.transform = 'scaleX(1)'
    const to = String(r.j.supplier), mailed = r.j.sent === true, lab = pill.querySelector('span')!
    l.textContent = mailed ? 'Sent' : 'Saved'
    if (mine('stock')) done.stock = practice ? ['Oat milk is coming', `${sent} cartons, tomorrow 6:40 am`] : mailed ? [`${esc(j.name)} is on order`, `${sent} from ${esc(to)}`] : ['Order written up', `Ring ${esc(to)}: no email went out`]
    waiting = practice ? 'Asking the supplier' : mailed ? `Sent to ${to}` : ''
    lab.textContent = waiting; pill.className = waiting ? 'al-pill on' : 'al-pill'
    if (practice) later(() => { lab.textContent = 'They said yes, 6:40 am'; pill.className = 'al-pill on yes'; if (view === 'home' && !a.busy) act(async () => { say('They said yes!'); pose({ aL: 2.7, aR: 2.7, mouth: 1 }, 'happy'); burst('heart', A.x, A.y - 90, 4); if (A.plat) await jump(A.plat, .7, { flip: true }); await wait(500); pose({}, 'open') }); later(() => { pill.className = 'al-pill' }, 4500) }, 8000)
    else if (mailed) later(() => { pill.className = 'al-pill' }, 9000)
    act(async () => {
      pose({ aL: 2.9, aR: 2.9, mouth: 1 }, 'happy')
      if (mailed) { plane(); beep(300, 1200, .4); say('Off it goes!', 1500) } else say(`I wrote it up. ${to} has no email with me, so give them a ring.`, 5000)
      await jump(fl(), .2, { h: 110, flip: true }); await wait(mailed ? 1100 : 3200)
      go('home', async () => { if (pill.classList.contains('on') && practice) { await jump(pill, .55); pose({ sit: 1 }); say('I’ll wait up here.'); await wait(2600); pose({}) } await hello.home() })
    })
  }
  const planeG = new T.BufferGeometry(); planeG.setAttribute('position', new T.Float32BufferAttribute([30, 0, 0, -24, 8, 20, -16, 0, 0, 30, 0, 0, -16, 0, 0, -24, 8, -20, 30, 0, 0, -16, 0, 0, -20, -12, 0], 3)); planeG.computeVertexNormals()
  function plane() { const W = app.clientWidth, m = M(planeG, std('#fff', { side: T.DoubleSide }), scene), c = new T.CatmullRomCurve3([[A.x + 20, A.y - 90], [W * .8, A.y - 190], [W * .6, A.y - 330], [W * .25, A.y - 230], [W * .5, A.y - 120], [W + 80, -80]].map(([x, y]) => new T.Vector3(x, -y, 350))); let t = 0, d = 0; fx.push(dt => { t += dt / 1.7; if (t >= 1) { scene.remove(m); return 0 } const p = c.getPoint(t), q = c.getTangent(t); m.position.copy(p); m.rotation.set(.7, 0, Math.atan2(q.y, q.x)); m.scale.setScalar(1.25); if ((d += dt) > .05) { d = 0; burst('puff', p.x, -p.y, 1) } return 1 }) }

  // ── Shift: she carries the person over ──
  let pick: number | null = null
  function choose(i: number) {
    pick = null; const b = $(`[data-h="${i}"]`), ask = $<HTMLButtonElement>('.ask'), p = J.shift.people[i]; ask.disabled = true; ask.textContent = 'On the way'; drop(); $('.al-slot').innerHTML = 'Who’s<br>in?'; app.querySelectorAll<HTMLElement>('.ppl .face').forEach(f => { f.style.opacity = '1' })
    act(async () => {
      pose({ mouth: .7 }); await jump(b, .5, { h: 70 })
      const f = b.querySelector<HTMLElement>('.face')!, c = f.cloneNode(true) as HTMLElement; c.classList.add('al-fc'); app.append(c); a.carry = c; f.style.opacity = '.15'
      pose({ aL: 2.75, aR: 2.75, mouth: .7 }, 'happy'); beep(400, 700, .1); await wait(280); await jump(fl(), .25, { h: 90 })
      if (p.busy || p.over) {
        pose({ aL: 2.75, aR: 2.75, lean: .15 }, 'wow'); say(p.busy ?? `${p.first} would hit ${p.over} hours. That’s overtime.`, 3400); await wait(1500); await jump(b, .5, { h: 80 }); drop(); f.style.opacity = '1'; pose({}, 'open')
        if (p.busy) ask.textContent = 'Pick someone else'; else { pick = i; ask.disabled = false; ask.textContent = `Put ${p.first} on anyway` }
        await jump(fl(), .22); return
      }
      await walk(.5); PV.sq = 6; const s = rect($('.al-slot')), q = rect(c); a.carry = null
      c.animate([{ transform: c.style.transform }, { transform: `translate(${(q.l + s.l + 8) / 2}px,${q.t - 40}px) rotate(180deg)`, offset: .5 }, { transform: `translate(${s.l + 5}px,${s.t + 5}px) rotate(360deg)` }], { duration: still ? 1 : 480, easing: 'ease-in-out', fill: 'forwards' })
      later(() => c.remove(), still ? 1 : 480); pose({ aL: 2, aR: 2, mouth: 1 }, 'happy'); await wait(480)
      $('.al-slot').innerHTML = `<div class="face" style="background:${FACES[i % FACES.length]};margin:0">${esc(p.first[0])}</div>`; burst('#ffd25e', s.l + 36, s.t + 30, 10); beep(600, 1100, .14)
      pick = i; ask.disabled = false; ask.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' }); ask.textContent = practice ? `Ask ${p.first}` : `Put ${p.first} on`; say(practice ? 'She fits. Shall I ask her?' : `${p.first} fits. Shall I?`); await wait(800); pose({}, 'open')
    })
  }
  async function roster(ask: HTMLButtonElement) {
    const p = J.shift.people[pick!], was = ask.textContent; ask.disabled = true; ask.textContent = 'One moment'
    let r = { ok: true, j: { published: true } as Record<string, unknown> }
    if (!practice) r = chosen.shift ? await send('/api/aria-live/pick', 'POST', { ...slot, staff_id: p.id }) : await send('/api/staff/cover', 'POST', { shift_id: J.shift.id, action: 'assign', staff_id: p.id })
    if (gone) return
    if (!r.ok) { ask.disabled = false; ask.textContent = was; act(async () => { a.hold('box'); pose({ lean: .1 }, 'sad'); say(why(r.j), 5000); await wait(3200); a.hold(null); pose({}, 'open') }); return }
    ask.textContent = 'Done'; if (mine('shift')) done.shift = practice ? ['Tomorrow is covered', 'Priya has the 9 am shift'] : [chosen.shift ? `${esc(p.first)} is on ${esc(J.shift.when.split(',')[0])}` : 'The shift is covered', `${chosen.shift ? esc(J.shift.when.split(', ')[1]) : `${esc(p.first)} has it`}${r.j.published === false ? '. Publish the roster to show it' : ', and it’s in their app'}`]
    act(async () => { say(practice ? 'Priya said yes!' : `${p.first} is on.`); pose({ aL: 2.8, aR: 2.8, mouth: 1 }, 'happy'); burst('heart', A.x, A.y - 90, 5); await jump(fl(), .4, { flip: true }); await wait(800); go('home') })
  }

  // ── Price: she stamps the ticket ──
  function stamp(o: number) {
    const j = J.price, { price, keep } = afterDiscount(j, o); off = o; app.querySelectorAll<HTMLElement>('[data-o]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.o === String(o))))
    const set = () => { const pr = app.querySelector('.pr'); if (!pr || off !== o) return; pr.textContent = money(price); $('.was').textContent = money(j.price); app.querySelector('.al-st')?.remove(); $('.al-tick').insertAdjacentHTML('beforeend', `<span class="al-st">${o}%</span>`); if (!still) $('.al-st').animate([{ scale: 2.4, opacity: 0 }, { scale: 1, opacity: 1 }], { duration: 160 }); const p = $<HTMLButtonElement>('.put'); p.disabled = false; p.textContent = practice ? 'Put it on the board' : 'Take it off at the till' }, t = later(set, 900)
    act(async () => { pose({ aL: 2.8, aR: 2.8 }, 'wow'); await jump($('.al-tick'), .72, { h: 60 + o * 3, mid: .3, flip: o === 30 }); clearTimeout(t); set(); burst('#e8623d', A.x, A.y, 6 + o / 3); if (!still) app.animate([{ transform: 'none' }, { transform: `translateY(${o / 4}px)` }, { transform: 'none' }], { duration: 180 }); navigator.vibrate?.(o); await wait(200); pose({ mouth: 1 }, keep != null && keep < 0 ? 'wow' : 'happy'); await jump(fl(), .2); say(keep == null ? 'I don’t know what these cost you.' : keep < 0 ? `Careful. That loses ${money(-keep)} on each.` : `You still make ${money(keep)} on each.`); await wait(900); pose({}, 'open') })
  }
  async function discount(b: HTMLButtonElement) {
    const j = J.price, was = b.textContent; b.disabled = true; b.textContent = 'One moment'
    let r = { ok: true, j: {} as Record<string, unknown> }
    if (!practice) r = await send('/api/pos/promotions', 'POST', { name: `${j.name}, ${off}% off today`, promotion_type: 'percent_off', discount_percent: off, applies_to: 'product', product_id: j.product_id, product_ids: [j.product_id], starts_at: new Date().toISOString(), ends_at: j.ends_at, active: true, notes: 'Marked down with Aria' })
    if (gone) return
    if (!r.ok) { b.disabled = false; b.textContent = was; act(async () => { a.hold('box'); pose({ lean: .1 }, 'sad'); say(why(r.j), 5000); await wait(3200); a.hold(null); pose({}, 'open') }); return }
    b.textContent = 'It’s on'; if (mine('price')) done.price = [practice ? 'Croissants marked down' : `${esc(j.name)} marked down`, practice ? `${off}% off until close` : `${off}% off at the till until midnight`]
    act(async () => { say('Smells like a bargain.'); pose({ mouth: 1 }, 'happy'); burst('coin', A.x, A.y - 80, 8); await jump(fl(), .3, { flip: true }); await wait(800); go('home') })
  }

  // ── Switches ──
  const S = SWITCHES.map(s => ({ ...s, p: 0, to: false, run: false }))
  const paint = (i: number) => { const v = app.querySelector(`[data-s="${i}"] svg`); if (v) v.innerHTML = S[i].f(S[i].p) }
  function roll(s: (typeof S)[number]) { const i = S.indexOf(s); if (still) { s.p = +s.to; paint(i); return } if (s.run) return; s.run = true; let l = performance.now(); const st = (n: number) => { if (gone) return; s.p = cl(s.p + (s.to ? 1 : -1) * (n - l) / s.d); l = n; paint(i); if (s.p === +s.to) s.run = false; else requestAnimationFrame(st) }; requestAnimationFrame(st) }
  const count = () => { const n = S.filter(s => s.to).length, c = app.querySelector('.cnt'); if (c) { c.textContent = on ? n + ' of 10 on' : 'One moment…'; $('.all').textContent = n === 10 ? 'All off' : 'All on'; $<HTMLButtonElement>('.all').hidden = !practice } return n }
  function flip(i: number) {
    if (!on) return
    const s = S[i], b = $(`[data-s="${i}"]`), to = !s.to; s.to = to; b.setAttribute('aria-checked', String(to)); const n = count(), t = later(() => roll(s), 850)
    if (!practice) void send('/api/aria-live/switches', 'PATCH', { key: s.key, on: to }).then(r => { if (gone) return; if (r.ok) { on![s.key] = to; return } if (s.to !== to) return; s.to = !to; app.querySelector(`[data-s="${i}"]`)?.setAttribute('aria-checked', String(!to)); count(); later(() => roll(s), 900); say(why(r.j), 4000) })
    act(async () => {
      pose({ aL: 2.4, aR: 2.4, mouth: 1 }, 'wow'); await jump(b.querySelector('svg') as unknown as HTMLElement, to ? .28 : .72, { mid: .62, flip: true }); clearTimeout(t); roll(s); await wait(90); pose({ mouth: 1 }, 'happy')
      const o = b.parentElement!.children[i % 2 ? i - 1 : Math.min(i + 1, 9)] as HTMLElement; await jump(o, .5, { h: 70 })
      if (n === 10 && to) { say('All ten!'); for (let k = 0; k < 3; k++) { burst('coin', A.x, A.y - 90, 5); await jump(o, .5, { h: 60, flip: k === 1 }) } }
      await wait(700); pose({}, 'open')
    })
  }

  // ── Taps ──
  let tt = 0, forget: (() => void) | null = null
  const settleForget = () => { const f = forget; forget = null; f?.() }
  function toast(m: string, undo: () => void) { const t = $('.al-toast'); t.querySelector('span')!.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = window.setTimeout(() => { t.classList.remove('on'); settleForget() }, 5000); t.querySelector('button')!.onclick = () => { clearTimeout(tt); t.classList.remove('on'); forget = null; undo() } }
  const restart = (p: boolean) => { practice = p; pill.className = 'al-pill'; void load().then(() => { if (!gone) go('home') }); if (!p) go('home') }
  body.onclick = e => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button'); if (!b || b.disabled) return; const d = b.dataset, is = (c: string) => b.classList.contains(c); a.wake()
    if (d.j) { const k = d.j as Job; beep(400, 600, .08); if (pack!.unread.includes(k) && !done[k]) { restart(false); return } if (!practice && (done[k] || !pack![k])) { later(() => choose_(k), still ? 0 : 520); act(async () => { pose({ aL: 2.6, aR: 2.6, mouth: 1 }, 'happy'); await jump(b, .6, { h: 70 }) }); return } if (done[k] || !pack![k]) { act(async () => { await jump(b, .8, { h: 80 }); pose({ mouth: 1 }, 'happy'); say(done[k] ? 'Done and dusted.' : 'All good here.'); await wait(900); pose({}, 'open') }); return } later(() => go(k), still ? 0 : 520); act(async () => { pose({ aL: 2.6, aR: 2.6, mouth: 1 }, 'happy'); await jump(b, .6, { h: 70 }) }) }
    else if (d.w !== undefined) { if (opt.onAsk) opt.onAsk(); else window.location.assign('/dashboard/approvals') }
    else if (d.fi) { const f = finds.find(x => x.id === d.fi); if (f) { later(() => openFind(f), still ? 0 : 480); act(async () => { pose({ aL: 2.6, aR: 2.6, mouth: 1 }, 'happy'); await jump(b, .6, { h: 70 }) }) } }
    else if (d.x) void fix(+d.x, b); else if (is('nope')) { later_ = addLater(one!.id); setNeeds(finds, later_); go('home') }
    else if (d.pk) void take('id=' + encodeURIComponent(d.pk), b); else if (d.day) { slot.date = d.day; body.querySelectorAll<HTMLElement>('[data-day]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); act(async () => { await jump(b, .5, { h: 60 }); await jump(sheet, .74) }) }
    else if (is('free')) { if (!slot.start || !slot.end || slot.start === slot.end) say('I need a start and a finish.'); else void take(`date=${slot.date}&start=${slot.start}&end=${slot.end}`, b) }
    else if (is('other')) choose_(view as Job)
    else if (is('bk')) go('home'); else if (is('day')) go('day'); else if (is('wear')) go('dress')
    else if (d.dress) { worn = { ...dress(), [d.dress]: d.v } as Dress; if (d.dress === 'who') worn.fur = CHARACTERS.find(c => c.id === d.v as Who)!.fur; saveDress(worn); if (d.dress === 'who') body.querySelector('.worn')?.toggleAttribute('hidden', isCast(worn.who)); if (d.dress === 'who') body.querySelectorAll<HTMLElement>('[data-dress="fur"]').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.v === worn.fur))); body.querySelectorAll<HTMLElement>(`[data-dress="${d.dress}"]`).forEach(x => x.setAttribute('aria-pressed', String(x === b))); beep(500, 900, .09); act(async () => { a.hold(null); pose({ aL: 1.5, aR: 1.5, mouth: 1 }, 'happy'); say(['Ooh, yes.', 'Very me.', 'How do I look?', 'Fancy!'][Math.floor(Math.random() * 4)], 1500); burst('#ffd25e', A.x, A.y - 60, 7); await jump(sheet, .5, { h: 70 }); await wait(700); pose({}, 'open') }) }
    else if (is('again')) restart(false); else if (is('retry')) { if (view === 'pick') { lost = false; draw(); void readPick() } else if (view === 'keep') { mem = null; draw(); void readMem() } else if (view === 'sws') { on = null; draw(); void readSw() } else { draw(); void readDay() } }
    else if (is('try') || is('redo')) restart(true); else if (d.real !== undefined) restart(false)
    else if (d.u) { supplier = d.u; draw() }
    else if (d.h) choose(+d.h); else if (is('ask') && view === 'shift') void roster(b); else if (d.o) stamp(+d.o); else if (is('put')) void discount(b)
    else if (d.b) act(async () => { const h = day!.hours[+d.b!]; await jump(b, .5, { h: 70, flip: Math.random() < .5 }); say(`${money(h.total).replace('.00', '')} at ${hourName(h.h)}`); burst('coin', A.x, A.y - 70, Math.round(3 + h.total / Math.max(1, ...day!.hours.map(x => x.total)) * 5)) })
    else if (d.m) { const c = b.parentElement!, open = c.classList.toggle('open'); b.setAttribute('aria-expanded', String(open)); act(async () => { await jump(c, .82, { h: 80 }); pose({ mouth: .7 }); await wait(500); pose({}) }) }
    else if (d.f) {
      settleForget(); const i = mem!.findIndex(m => m.id === d.f), it = mem![i], c = b.closest<HTMLElement>('.mem')!; mem = mem!.filter(m => m !== it)
      // Forgotten for good once the Undo is gone, not before.
      if (!practice) forget = () => { void send('/api/aria/memory?id=' + encodeURIComponent(it.id), 'DELETE').then(r => { if (!r.ok && !gone) { mem?.splice(i, 0, it); redraw('keep'); say(why(r.j), 4000) } }) }
      later(() => { if (!c.isConnected) return; if (still) { redraw('keep'); return } c.animate([{ transform: 'none', opacity: 1 }, { transform: 'scaleY(.05)', opacity: 0 }], { duration: 200, fill: 'forwards' }).onfinish = () => redraw('keep') }, 560)
      act(async () => { pose({ aL: 2.6, aR: 2.6 }, 'wow'); await jump(c, .7, { h: 120 }); pose({ mouth: 1 }, 'happy'); say('Gone. What were we talking about?', 2400); await wait(1200); pose({}, 'open') })
      toast('Forgotten', () => { mem!.splice(i, 0, it); redraw('keep'); act(async () => { say('Ah, now I remember.') }) })
    } else if (is('all')) { const to = count() < 10; S.forEach((s, i) => { if (s.to !== to) { s.to = to; $(`[data-s="${i}"]`).setAttribute('aria-checked', String(to)); later(() => roll(s), 260 + i * 150) } }); count(); act(async () => { pose({ aL: 2.7, aR: 2.7, mouth: 1 }, 'happy'); const c = [...app.querySelectorAll<HTMLElement>('.sw10')]; for (let i = 0; i < 4; i++) await jump(c[i], .5, { h: 60, flip: i === 3 }); say(to ? 'All ten!' : 'Lights out.'); await wait(900); pose({}, 'open') }) }
    else if (d.s) flip(+d.s)
  }
  body.oninput = e => { const t = e.target as HTMLInputElement; if (t.classList.contains('al-find')) { find = t.value; $('.al-list').innerHTML = rows() } else if (t.dataset.t) slot = { ...slot, [t.dataset.t]: t.value } }
  $('.al-nav').onclick = e => { const b = (e.target as Element).closest<HTMLElement>('button'); if (!b) return; if (b.dataset.ask !== undefined) opt.onAsk?.(); else go(b.dataset.v as View) }
  if (opt.onOpen) app.addEventListener('click', e => { const l = (e.target as Element).closest<HTMLAnchorElement>('a[href^="/"]'); if (l) { e.preventDefault(); opt.onOpen!(l.getAttribute('href')!, l.textContent ?? 'Aria') } })
  $('.al-snd').onclick = () => { a.setSound(!a.sound); $('.al-snd').setAttribute('aria-pressed', String(a.sound)) }
  $('.al-exit').onclick = opt.onExit
  app.onclick = e => { if ((e.target as Element).closest('button,a,input,.floor,.al-hit')) return; const r0 = app.getBoundingClientRect(), x = e.clientX - r0.left, y = e.clientY - r0.top, r = rect(sheet); if (y < r.t) act(async () => { pose({ aL: 2.8, aR: 2.8, mouth: 1 }, 'wow'); await jump(sheet, cl(x / r.w, .1, .9), { h: cl(r.t - y - 60, 50, Math.max(60, r.t - 110)) }); pose({}, 'open') }) }
  const hide = () => settleForget(); window.addEventListener('pagehide', hide)

  // ── Start ──
  const first = load(); draw(); { const [t, s] = title(); head.querySelector('h1')!.textContent = t; head.querySelector('p')!.textContent = s }
  $('[data-v="home"]').setAttribute('aria-current', 'page'); pose({ aL: 2.6, aR: 2.6, mouth: 1 }, 'wow')
  void first.then(() => { if (gone) return; if (view === 'home') { draw(); heading() } act(async () => {
    if (opt.begin && pack) { const g = opt.begin; kind = g.job; if (g.id) { const r = await saveFetch(`/api/aria-live/pick?of=${g.job}&id=${encodeURIComponent(g.id)}`, { inline: true }); if (gone) return; if (r.ok) { chosen = { [g.job]: await r.json() } as typeof chosen; go(g.job); return } } else if (pack[g.job]) { go(g.job); return } else { choose_(g.job); return } }
    await wait(1200); pose({ aR: 2.7, mouth: 1 }, 'happy'); let met = false; try { met = localStorage.getItem('aria_met') === '1'; localStorage.setItem('aria_met', '1') } catch { /* private window: she says hello again */ }
    say(met ? hour < 12 ? 'Morning!' : hour < 17 ? 'Good to see you.' : 'Evening!' : 'Hi, I’m Aria. Poke me, pick me up, throw me.', met ? 1800 : 4200)
    for (let i = 0; i < 6; i++) { Q.aR = i % 2 ? 1.7 : 2.3; await wait(180) } pose({}, 'open'); await wait(met ? 700 : 2600); await hello.home() }) })
  return () => { settleForget(); gone = true; clearTimeout(tt); late.forEach(clearTimeout); window.removeEventListener('pagehide', hide); planeG.dispose(); a.destroy(); app.innerHTML = '' }
}
