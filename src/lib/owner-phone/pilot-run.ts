/** ARIA-PHONE-8 — one job, done in sight: look, choose, go to it, press it, look again. Apart from the drawing and the voice, so it can be tested. */
import { dropUnread, flatSeen, honest, type Option, type Snapshot } from '@/lib/errands/guard'
import type { Rope } from './trust'
import { gateAt, strange, MOVES, stuck, type PilotMove, type Where } from './pilot'
import type { Spot, Surface } from './surface'

export interface Body {
  /** Her character goes there. Resolves when she stands on it. */
  to(at: Spot): Promise<void>
  /** The press itself, as it is seen. */
  hit(): void
  note(words: string, site: string): void
}
/** yes, no, or other words he said instead: those are a correction and go into the job. */
export type Reply = 'yes' | 'no' | { said: string }
export interface Talk { ask(words: string): Promise<Reply>; /** His to do. Resolves when he says he has, or 'no'. */ his(words: string): Promise<Reply>; tell(words: string): Promise<Reply> }
export interface Ended { how: 'done' | 'stopped' | 'stuck' | 'lost'; say: string; options: Option[]; /** Every step, for the record and for carrying on. */ did: string[] }
export interface Look { goal: string; where: Where; page: Snapshot; did: string[]; left: number }
export type Think = (l: Look) => Promise<{ move: PilotMove | null; note: string } | null>

export async function pilot(o: { goal: string; where: Where; start?: string; surface: Surface; body: Body; talk: Talk; think: Think; on: () => boolean; rope?: Rope; /** He said to stop asking about this button (trust.ts). */ trusted?: (at: string, words: string) => boolean; /** He was asked about this button, and answered. */ said?: (at: string, words: string, yes: boolean) => void; /** What was already done, when this carries on from before. */ before?: string[]; /** He showed her this one, so doing the same thing three times is not being stuck. */ shown?: boolean }): Promise<Ended> {
  const { surface: f, body, talk } = o, did: string[] = [...(o.before ?? [])], seen: string[] = [], links = new Set<string>(), been = new Set<string>()
  const end = (how: Ended['how'], say: string, options: Option[] = []): Ended => ({ how, say: dropUnread(say, flatSeen(seen.join(' ') + ' ' + o.goal)), options: honest(options, seen.join(' '), links), did })
  const halted = () => end('stopped', 'Okay, I’ve stopped.')
  if (o.start) await f.open(o.start)
  let wrong = 0
  for (let k = 0; k < MOVES; k++) {
    if (!o.on()) return halted()
    let s: Snapshot
    try { s = await f.read() } catch { if (++wrong > 2) return end('lost', 'That page stopped answering me.'); continue }
    try { been.add(new URL(s.url).hostname.replace(/^www\./, '')) } catch { /* not a page yet */ }
    seen.push(s.text, ...s.items.map(i => i.text)); links.add(s.url); for (const i of s.items) if (i.href) links.add(i.href)
    const t = await o.think({ goal: o.goal, where: o.where, page: s, did: did.slice(-14), left: MOVES - k })
    if (!o.on()) return halted()
    if (!t) return end('lost', 'I lost my connection part way. What I’ve done so far is still there.')
    const m = t.move
    if (!m) { did.push('(no usable move)'); if (++wrong > 3) return end('stuck', 'I can’t see how to do that from here.'); continue }
    if (m.do === 'done') return end('done', m.say || 'Done.', m.options)
    if (m.do === 'stop') {
      const r = await talk.tell(m.say || 'I need something from you for this.')
      if (r === 'no' || !o.on()) return halted()
      did.push(r === 'yes' ? 'The owner says: yes, carry on' : 'The owner says: ' + r.said); continue
    }
    const was = 'n' in m ? s.items.find(i => i.n === m.n) : undefined, its = was?.text || was?.name || '', may = m.do === 'click' && o.where === 'aria' && !!o.trusted?.(s.url, its)
    let g = gateAt(o.rope ?? 'usual', m, s, o.where)
    const far = m.do === 'goto' && o.where === 'web' && g.is === 'go' ? strange(m.url, o.goal, s, been) : null
    if (far) { g = { is: 'ask', say: 'I’d like to open ' + far + '. Is that okay?' }; been.add(far) }
    // trust shortens the asking and nothing else; the words are read again first, and the page's own "are you sure?" still comes to him
    if (may && g.is === 'ask' && o.rope !== 'careful' && o.rope !== 'look' && 'n' in m && (await f.words(m.n)).replace(/\s+/g, ' ').trim().toLowerCase() === its.toLowerCase()) g = { is: 'go' }
    const site = (() => { try { return new URL(s.url).hostname.replace(/^www\./, '') } catch { return '' } })()
    if (g.is === 'no') { did.push('REFUSED: ' + g.say); if (++wrong > 4) return end('stuck', 'I got stuck on this page.'); continue }
    body.note(t.note || 'Looking at the page', site)
    const line = m.do === 'go' ? 'opened ' + m.page : m.do === 'goto' ? 'opened ' + m.url.slice(0, 120) : 'n' in m ? m.do + ' “' + (s.items.find(i => i.n === m.n)?.text || s.items.find(i => i.n === m.n)?.name || '').slice(0, 60) + '”' + ('text' in m ? ' = ' + m.text.slice(0, 80) : '') : m.do
    try {
      let sure = false
      if ('n' in m) { const at = await f.spot(m.n); if (at) await body.to(at); if (!o.on()) return halted() }
      if (g.is !== 'go') {
        const before = 'n' in m ? await f.words(m.n) : '', r = await (g.is === 'his' ? talk.his(g.say) : talk.ask(g.say))
        if (!o.on()) return halted()
        if (g.is === 'ask' && o.where === 'aria' && typeof r === 'string') o.said?.(s.url, its, r === 'yes')
        if (r === 'no') return end('stopped', 'Okay, I’ve left it there. I didn’t press it.')
        if (r !== 'yes') { did.push('NOT pressed. The owner says: ' + r.said); continue }
        if (g.is === 'his') { did.push('The owner did this step: ' + line); continue }
        // his yes was for those words. If the button says something else now, it is not a yes any more
        if ('n' in m && await f.words(m.n) !== before) { did.push('NOT pressed: the button changed while asking'); continue }
        sure = true
      }
      if (m.do === 'go') await f.open(m.page)
      else if (m.do === 'goto') await f.open(m.url)
      else if (m.do === 'click') {
        body.hit()
        const q = await f.press(m.n, sure)
        if (q) { // the page itself asks "are you sure?": he answers that too
          const r = await talk.ask('It asks: ' + q.slice(0, 160)); if (!o.on()) return halted()
          if (r === 'no') return end('stopped', 'Okay, I’ve left it as it was.')
          if (r !== 'yes') { did.push('NOT pressed. The owner says: ' + r.said); continue }
          await f.press(m.n, true)
        }
      } else if (m.do === 'type') { body.hit(); await f.type(m.n, m.text, m.enter) }
      else if (m.do === 'select') { body.hit(); if (!await f.select(m.n, m.text)) throw new Error('no such choice') }
      else if (m.do === 'scroll') await f.scroll('top' in m && m.top === true); else if (m.do === 'back') await f.back(); else await new Promise(r => setTimeout(r, 900))
      did.push(line)
    } catch (e) { did.push('DID NOT WORK: ' + line + ' (' + (e as Error).message.slice(0, 80) + ')'); if (++wrong > 5) return end('stuck', 'This page wouldn’t work for me.') }
    if (!o.shown && stuck(did)) return end('stuck', 'I keep ending up in the same place, so I’ve stopped.')
  }
  return end('stuck', 'That’s taking more steps than it should, so I’ve stopped. What I’ve done so far is still there.')
}
