'use client'
/** TRY-OUT — pick one item, give it a new name and price for two weeks, and see whether it earned more. Every figure is worked out by code from the shop's own sales. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Printer } from 'lucide-react'
import { saveFetch } from '@/lib/api/save-fetch'
import { useRead } from '@/lib/query/use-read'
import { COLOURS, DAYS, each, nameProblem, toBeat, type Result, type TryOut } from '@/lib/tryout/tryout'
import { Poster } from './Poster'
import s from './page.module.css'

interface Item { id: string; name: string; line: string; price: number; cost: number; gst: boolean; image_url: string | null; units: number; keep: number; profit: number; min: number; max: number; from: number }
interface Going { t: TryOut; image_url: string | null; day: number; seen: { units: number; revenue: number }; line: number | null; short: boolean; result: Result | null }
interface Data {
  shop: { name: string; today: string }; current: Going | null; past: Array<{ t: TryOut; image_url: string | null; result: Result | null }>
  pick: { id: string; less: boolean } | null; items: Item[]; waitingOn: { units: number; weeks: number; no_cost: number; items: number }
}
type Name = { name: string; line: string; claims: string[] }
const money = (n: number) => '$' + n.toFixed(2), whole = (n: number) => '$' + Math.abs(Math.round(n)).toLocaleString('en-AU')
const add = (ymd: string, n: number) => { const d = new Date(ymd + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const say = (ymd: string) => new Date(ymd + 'T00:00:00Z').toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const nextMonday = (today: string) => { let d = add(today, 1); while (new Date(d + 'T00:00:00Z').getUTCDay() !== 1) d = add(d, 1); return d }
const paint = (c: string) => ({ '--c': c }) as React.CSSProperties
const ALL_TRUE = 'Everything in the name and the words is true'

function Photo({ url, name }: { url: string | null; name: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img className={s.pic} src={url} alt="" loading="lazy" /> : <span className={`${s.pic} ${s.none}`} aria-hidden="true">{name[0]}</span>
}

function Choose({ d, reload }: { d: Data; reload: () => Promise<void> }) {
  const [id, setId] = useState(d.pick?.id ?? d.items[0].id), item = d.items.find(i => i.id === id) ?? d.items[0]
  const [names, setNames] = useState<Name[] | null>(null), [pick, setPick] = useState(-1), [own, setOwn] = useState(''), [line, setLine] = useState(item.line)
  const [price, setPrice] = useState(item.from), [extra, setExtra] = useState(''), [colour, setColour] = useState<(typeof COLOURS)[number]>(COLOURS[0])
  const [start, setStart] = useState(nextMonday(d.shop.today)), [ticks, setTicks] = useState<string[]>([]), [busy, setBusy] = useState(false), [bad, setBad] = useState('')
  const kept = useRef(new Map<string, Name[]>()), typed = useRef(''); typed.current = own

  useEffect(() => {
    let left = false
    setPick(-1); setOwn(''); typed.current = ''; setLine(item.line); setPrice(item.from); setExtra(''); setTicks([]); setBad('')
    const use = (got: Name[]) => { if (left) return; setNames(got); if (got[0] && !typed.current.trim()) { setPick(0); setLine(got[0].line || item.line) } }
    const had = kept.current.get(item.id)
    if (had) { use(had); return }
    setNames(null)
    void saveFetch('/api/try-outs/names', { method: 'POST', inline: true, alone: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ product_id: item.id }) })
      .then(r => (r.ok ? r.json() : { names: [] })).catch(() => ({ names: [] })).then((r: { names?: Name[] }) => { const got = r.names ?? []; if (got.length) kept.current.set(item.id, got); use(got) })
    return () => { left = true }
    // Only a different item starts again: reading the sales afresh must not wipe what is half typed.
  }, [item.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const chosen = pick >= 0 ? names?.[pick] : undefined, name = chosen ? chosen.name : own.trim() || item.name, claims = chosen?.claims ?? [ALL_TRUE]
  const more = Math.max(0, Number(extra) || 0), week = item.units / 4
  const need = useMemo(() => { const n = toBeat({ before: { units: item.units, profit: item.profit, peers: 0 }, now: { name, line, price }, cost: item.cost, extra: more, gst: item.gst }); return n === null ? null : Math.ceil(n / 2) }, [item, name, line, price, more])
  const wrong = !chosen && own.trim() ? nameProblem(own, item.name, true) : null, same = name === item.name && price === item.price
  const ready = !wrong && !same && need !== null && claims.every(c => ticks.includes(c)), spare = need === null ? 0 : Math.floor(week) - need

  const go = async () => {
    setBusy(true); setBad('')
    const r = await saveFetch('/api/try-outs', { method: 'POST', inline: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ do: 'start', product_id: item.id, name, own: !chosen, line, price, extra: more, colour, start, claims, agreed: true }) })
    if (r.ok) await reload(); else setBad((await r.json().catch(() => null))?.error ?? 'That did not save. Please try again.')
    setBusy(false)
  }
  return (
    <div style={paint(colour)}>
      <h1>Give one item two weeks to earn more</h1>
      <p className={s.lead}>{d.pick?.id === item.id ? (d.pick.less ? `Start with ${item.name}. It sells steadily, but you keep less on each one than on the items beside it.` : `Start with ${item.name}. It sells the most, so you will know soonest.`) : `You sell about ${Math.round(week)} ${item.name} a week and keep ${money(item.keep)} on each.`}</p>
      {d.items.length > 1 && <div className={s.shelf} role="group" aria-label="Item to try">
        {d.items.map(i => <button key={i.id} type="button" className={s.pick} aria-pressed={i.id === item.id} onClick={() => setId(i.id)}><Photo url={i.image_url} name={i.name} />{i.name}</button>)}
      </div>}
      <div className={s.two}>
        <div className={s.left}>
          <Poster colour={colour} name={name} line={line} price={price} photo={item.image_url} shop={d.shop.name} />
          <div className={s.under}>
            <div className={s.dots} role="radiogroup" aria-label="Poster colour">{COLOURS.map((c, i) => <button key={c} type="button" role="radio" aria-checked={c === colour} aria-label={`Colour ${i + 1}`} className={s.dot} style={{ '--d': c } as React.CSSProperties} onClick={() => setColour(c)}><i /></button>)}</div>
          </div>
        </div>
        <div className={s.steps}>
          <section className={s.step}>
            <h2>What will you call it?</h2>
            {names === null && <p className={s.soft} role="status">Aria is thinking of names…</p>}
            {!!names?.length && <div className={s.chips}>{names.map((n, i) => <button key={n.name} type="button" className={s.chip} aria-pressed={pick === i} onClick={() => { setPick(i); setOwn(''); setLine(n.line || item.line); setTicks([]) }}>{n.name}</button>)}</div>}
            <label className={s.field}>{names?.length ? 'Or type your own' : 'Type a name'}<input value={own} maxLength={40} placeholder={item.name} onChange={e => { setOwn(e.target.value); if (pick !== -1) { setPick(-1); setTicks([]) } }} /></label>
            {wrong && <p className={s.bad} role="alert">{wrong}</p>}
            <label className={s.field}>A few words under it<input value={line} maxLength={110} onChange={e => setLine(e.target.value)} /></label>
          </section>
          <section className={s.step}>
            <h2>What will it cost?</h2>
            <div className={s.big}>
              {need === null ? <strong style={{ gridColumn: '1/-1' }}>At this price you lose money on every one.</strong> : <><span className={s.num}>{need}</span><strong>a week to make what you make now.<br />You sell about {Math.round(week)}.</strong></>}
              <div className={s.slide}>
                <label htmlFor="try-price"><span>New price</span><output>{money(price)}</output></label>
                <input id="try-price" type="range" min={item.min} max={item.max} step={0.5} value={price} onChange={e => setPrice(Number(e.target.value))} />
                <div className={s.ends}><span>Now {money(item.price)}</span>{need !== null && <span>You keep {money(each(price, item.cost + more, item.gst))} on each{item.gst ? ', after GST' : ''}</span>}</div>
              </div>
            </div>
            {need !== null && <p className={s.soft}>{spare > 0 ? `You could sell ${spare} fewer a week and be no worse off.` : spare < 0 ? `You would need ${-spare} more a week just to stay level.` : 'You need to sell the same number to stay level.'}</p>}
            <div className={s.row}>
              <label className={s.field}>Extra cost to make each one, $<input inputMode="decimal" value={extra} placeholder="0.00" onChange={e => setExtra(e.target.value.replace(/[^\d.]/g, ''))} /></label>
              <label className={s.field}>First day<input type="date" value={start} min={add(d.shop.today, 1)} max={add(d.shop.today, 60)} onChange={e => { if (e.target.value) setStart(e.target.value) }} /></label>
            </div>
          </section>
          <section className={s.step}>
            <h2>Is this true at your shop?</h2>
            <div>{claims.map(c => <label key={c} className={s.tick}><input type="checkbox" checked={ticks.includes(c)} onChange={() => setTicks(t => (t.includes(c) ? t.filter(x => x !== c) : [...t, c]))} />{c}</label>)}</div>
            <div className={s.acts}>
              <button type="button" className={s.go} disabled={!ready || busy} onClick={() => void go()}>{busy ? 'Saving…' : `Start on ${say(start).split(' ').slice(0, 3).join(' ')}`}</button>
              <button type="button" className={s.quiet} onClick={() => window.print()}><Printer size={18} aria-hidden="true" />Print the poster</button>
            </div>
            {bad && <p className={s.bad} role="alert">{bad}</p>}
            <p className={s.soft}>{same ? 'Change the name or the price to begin.' : `The till, menu and customer app change that morning. After ${say(add(start, DAYS - 1))} the old name and price come back on their own. You can stop it any time.`}</p>
          </section>
        </div>
      </div>
    </div>
  )
}

function Live({ g, shop, act, busy }: { g: Going; shop: string; act: (what: 'stop' | 'keep' | 'leave') => void; busy: boolean }) {
  const { t, line, seen, day, result: r } = g, left = line === null ? 0 : line - seen.units, top = Math.max(line ?? 1, seen.units) * 1.18, waiting = t.status === 'waiting'
  const pace = day > 0 ? Math.round((seen.units / day) * DAYS) : 0
  const poster = <div className={s.left}><Poster colour={t.colour} name={t.now.name} line={t.now.line} price={t.now.price} photo={g.image_url} shop={shop} /><div className={s.under}><button type="button" className={s.quiet} onClick={() => window.print()}><Printer size={18} aria-hidden="true" />Print the poster</button></div></div>
  if (r) {
    const gap = Math.round(r.profit) - Math.round(r.expected) // so the three figures on the page add up
    const most = Math.max(r.profit, r.expected, 1), wide = (n: number) => `${Math.max(3, (Math.max(0, n) / most) * 100)}%`
    return (
      <div style={paint(t.colour)} className={s.two}>
        {poster}
        <div className={s.steps}>
          <div><h1>{r.verdict === 'close' ? 'Too close to call' : r.verdict === 'paid' ? `${r.sure === 'fairly' ? 'It paid. You made' : 'It looks like you made'} ${whole(gap)} more.` : `${r.sure === 'fairly' ? 'It cost you' : 'It looks like it cost you'} ${whole(gap)}.`}</h1>
            <p className={s.lead}>{t.now.name} sold {r.sold} in two weeks at {money(t.now.price)}.{r.verdict === 'close' ? ' The difference is small enough to be luck.' : ''}</p></div>
          <div className={s.bars}>
            <div className={s.bar}>If nothing had changed<b style={{ width: wide(r.expected) }}>{r.expected < 0 ? '-' : ''}{whole(r.expected)}</b></div>
            <div className={s.bar}>{t.now.name}<b data-new="yes" style={{ width: wide(r.profit) }}>{r.profit < 0 ? '-' : ''}{whole(r.profit)}</b></div>
          </div>
          <div className={s.acts}>
            <button type="button" className={s.go} disabled={busy} onClick={() => act('keep')}>Keep the new one</button>
            <button type="button" className={s.quiet} disabled={busy} onClick={() => act('leave')}>Leave it as it was</button>
          </div>
          <p className={s.soft}>{t.by_hand ? 'You changed this item yourself during the two weeks, so Aria left it as it is.' : `${t.was.name} at ${money(t.was.price)} is back on the till while you decide.`}</p>
          <div className={s.why}>
            <div><h2>Where {whole(r.expected)} comes from</h2><p>{t.was.name} sold {Math.round(t.before.units / 4)} a week in the four weeks before. {r.peers === null ? 'Too little sold beside it to tell whether these weeks were quieter or busier.' : r.peers === 0 ? 'The items beside it sold the same in both.' : `The items beside it sold ${Math.abs(r.peers)}% ${r.peers < 0 ? 'less' : 'more'} in these two weeks, so ${r.units} was likely.`}</p></div>
            <div><h2>How sure is it?</h2><p>{r.sure === 'fairly' ? 'Fairly sure. The gap is bigger than two weeks of luck usually makes.' : r.sure === 'leaning' ? 'Not very. It leans this way, but luck could explain some of it.' : 'Not sure either way.'} New things also get tried once, so watch the next month.</p></div>
            <div><h2>What it can&apos;t tell you</h2><p>The name, the words and the price changed together, so the result belongs to all of them. Both amounts use the cost you entered.</p></div>
          </div>
        </div>
      </div>
    )
  }
  return (
    <div style={paint(t.colour)} className={s.two}>
      {poster}
      <div className={s.steps}>
        <div><h1>{waiting ? `Starts ${say(t.start)}` : left > 0 ? `${left} more to break even` : 'Past break even'}</h1>
          <p className={s.lead}>{waiting ? `Until then it stays ${t.was.name} at ${money(t.was.price)}.` : left > 0 ? `Day ${day} of ${DAYS}. At this pace it finishes near ${pace}.` : `Day ${day} of ${DAYS}. Everything from here is extra profit.`}</p></div>
        {!waiting && line !== null && <div className={s.track} role="img" aria-label={`${seen.units} sold, ${line} needed to break even`}><div className={s.fill} style={{ width: `${(seen.units / top) * 100}%` }} /><div className={s.mark} style={{ left: `${(line / top) * 100}%` }}><span>{line} to break even</span></div></div>}
        {g.short && <p className={s.bad} role="status">It is falling well short. Even a good second week is unlikely to reach the line.</p>}
        <dl className={s.facts}>
          {!waiting && <div><dt>Sold so far</dt><dd>{seen.units}</dd></div>}
          {waiting && line !== null && <div><dt>To break even over two weeks</dt><dd>{line} sold</dd></div>}
          <div><dt>Price</dt><dd>{money(t.now.price)}, was {money(t.was.price)}</dd></div>
          <div><dt>Last day</dt><dd>{say(t.end)}</dd></div>
        </dl>
        <div className={s.acts}><button type="button" className={s.quiet} disabled={busy} onClick={() => act('stop')}>{waiting ? 'Cancel it' : 'Stop and put it back'}</button></div>
      </div>
    </div>
  )
}

function NotYet({ w }: { w: Data['waitingOn'] }) {
  return (
    <>
      <h1>Not enough sales to learn from yet</h1>
      <p className={s.lead}>A try-out gives one item a new name and price for two weeks, then shows whether it earned more. With too few sales it would only measure luck.</p>
      <div className={s.need}>
        <div><b>{w.weeks} of 4</b><h2>Weeks with sales</h2><p>Aria compares with the last four weeks on this till.</p></div>
        <div><b>{w.units}</b><h2>Sold in those weeks</h2><p>One item needs to sell about 20 a week or more.</p></div>
        <div><b>{w.no_cost}</b><h2>Items without a cost</h2><p>Without a cost there is no profit to compare.</p></div>
      </div>
      <a className={s.quiet} href="/pos/products">Open your items</a>
    </>
  )
}

export default function TryOutsPage() {
  const read = useRead<Data>('/api/try-outs'), d = read.data, [busy, setBusy] = useState(false), [bad, setBad] = useState('')
  const act = async (what: 'stop' | 'keep' | 'leave') => {
    if (!d?.current) return
    setBusy(true); setBad('')
    const r = await saveFetch('/api/try-outs', { method: 'POST', inline: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ do: what, id: d.current.t.id }) })
    if (!r.ok) setBad((await r.json().catch(() => null))?.error ?? 'That did not save. Please try again.')
    await read.reload(); setBusy(false)
  }
  return (
    <div className={s.page}>
      <div className={s.wrap}>
        {read.error && <p className={s.bad} role="alert">{read.error} <button type="button" className={s.quiet} onClick={() => void read.reload()}>Try again</button></p>}
        {!d && !read.error && <><h1>Give one item two weeks to earn more</h1><div className={s.wait} role="status" aria-label="Reading your sales" /></>}
        {d && (d.current ? <Live g={d.current} shop={d.shop.name} act={w => void act(w)} busy={busy} /> : d.items.length ? <Choose d={d} reload={read.reload} /> : <NotYet w={d.waitingOn} />)}
        {bad && <p className={s.bad} role="alert">{bad}</p>}
        {!!d?.past.length && <section className={s.past}><h2 style={{ marginBottom: 14 }}>Tried before</h2>{d.past.map(({ t, image_url, result: r }) => <div key={t.id} className={s.old}><Photo url={image_url} name={t.now.name} /><div><strong>{t.now.name}</strong><p className={s.soft}>{t.status === 'kept' ? 'You kept it' : 'You left it as it was'} at {money(t.status === 'kept' ? t.now.price : t.was.price)}</p></div><strong>{!r ? '' : r.verdict === 'close' ? 'Too close to call' : `${whole(r.diff)} ${r.diff > 0 ? 'more' : 'less'}`}</strong></div>)}</section>}
      </div>
    </div>
  )
}
