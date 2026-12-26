// Bar 9 — no signal: after 5 ordinary opens the app still opens, Home and the next 4 weeks show marked "saved at", and in, break and out are each kept
// once with the phone's time and sent when the signal is back. The app's own background worker runs here; in the other checks it does not.
import { found, go, page, PAGES, phone, publishAhead, reload, seek, sel, settle, text, timeWords } from '../lib.mjs'

export default async function (t) {
  const { db, key, me } = t; await publishAhead(t, 4)
  const had = new Set((await db.rows('pos_timesheets', `&staff_member_id=eq.${me.id}`)).map(s => s.id)), w = await phone(t, { workers: true }), p = w.p
  for (const path of [PAGES.home, PAGES.schedule, PAGES.home, PAGES.schedule, PAGES.home]) { await p.goto(t.BASE + path, { waitUntil: 'load' }); await settle(p, 2500) }
  const worker = await p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration('/staff/'); return { there: !!r?.active, controls: !!navigator.serviceWorker.controller } })
  t.stored('the app\'s own worker is still on the phone after 5 opens', worker.there && worker.controls, worker.there ? (worker.controls ? 'there, and in charge of the page' : 'there, but not in charge of the page') : 'it is gone', 'there, in charge')
  // From an empty page: while one of the app's pages is still open its worker lives on and fills its copies again.
  await t.sabotage('the background worker and its copies are taken off the phone before the signal goes', async () => { await p.goto('about:blank'); const c = await w.c.newCDPSession(p); await c.send('Storage.clearDataForOrigin', { origin: t.BASE, storageTypes: 'service_workers,cache_storage' }); await p.waitForTimeout(1000) })
  await w.c.setOffline(true)
  const open = async path => { try { await p.goto(t.BASE + path, { waitUntil: 'domcontentloaded', timeout: 20000 }); await settle(p, 2500); return true } catch { return false } }
  const next = (await db.rows('pos_rosters')).filter(r => r.week_start > key.week_start).sort((a, b) => a.week_start.localeCompare(b.week_start)).map(r => r.shifts.find(s => s.staff_member_id === me.id))
  const schedule = await open(PAGES.schedule), sw = schedule ? await page(p) : '', marked = schedule && (await seek(p, 'saved-at').count()) > 0
  const home = await open(PAGES.home)
  try { await reload(t, w, 2000) } catch { t.note('with no signal a reload does not bring the app back') }
  if (!home) {  await w.c.setOffline(false); await reload(t, w); t.shown('Home opens with no signal and says when it was saved', false, 'Home would not open', '"Saved at" and a time'); t.shown('Shifts opens with no signal, with the next 4 weeks, marked the same way', false, schedule ? 'opened' : 'would not open', '4 weeks, marked'); t.measured(`worker ${worker.there ? 'kept' : 'gone'}; Home would not open with no signal`); return }
  const said = (await seek(p, 'saved-at').count()) ? await text(seek(p, 'saved-at').first()) : ''
  t.shown('Home opens with no signal and says when it was saved', /saved/i.test(said) && /\d/.test(said), said || 'no "saved at"', '"Saved at" and a time')
  const weeks = next.filter(s => s && timeWords(s.start_time.slice(11, 16)).test(sw) && sw.includes(String(+s.start_time.slice(8, 10)))).length
  t.shown('Shifts opens with no signal, with the next 4 weeks, marked the same way', schedule && marked && weeks === next.length && next.length === 4, schedule ? `${weeks} of 4 weeks${marked ? '' : ', not marked as saved'}` : 'would not open', '4 weeks, marked')

  // ── in, break and out with no signal ──
  const times = {}; for (const a of ['in', 'break_start', 'break_end', 'out']) {
    const b = await found(p, 'clock-button', { action: a }); times[a] = Date.now(); await b.click(); await p.waitForTimeout(a === 'break_start' ? 62000 : 2500)
    if (a === 'out' && await p.getByRole('dialog').count()) { await p.getByRole('dialog').getByRole('button', { name: 'Clock out' }).click().catch(() => {}); await p.waitForTimeout(1500) }
  }
  const kept = await (async () => { const l = seek(p, 'clock-waiting').first(); if (!(await l.count())) return 0; const n = await l.getAttribute('data-count'); return n ? Number(n) : (await text(l)).match(/Clock in|Start break|Break|Back from break|Clock out/g)?.length ?? 0 })()
  t.stored('nothing has reached the server yet, and the phone says 4 taps are waiting', kept === 4 && (await db.rows('pos_timesheets', `&staff_member_id=eq.${me.id}`)).every(s => had.has(s.id)), `${kept} waiting`, '4 waiting')
  await w.c.setOffline(false); await p.evaluate(() => window.dispatchEvent(new Event('online'))); await p.waitForTimeout(6000); await reload(t, w, 4000)
  const sent = (await db.rows('pos_timesheets', `&staff_member_id=eq.${me.id}`)).filter(s => !had.has(s.id)), s = sent[0], close = (iso, ms) => !!iso && Math.abs(Date.parse(iso) - ms) < 61000
  t.stored('once the signal is back there is one record, with the phone\'s own times', sent.length === 1 && close(s.clock_in, times.in) && close(s.clock_out, times.out) && Number(s.break_minutes) >= 1 && Number(s.break_minutes) <= 2, sent.length === 1 ? `in ${s.clock_in?.slice(11, 16)}, out ${s.clock_out?.slice(11, 16) ?? 'none'} UTC, break ${s.break_minutes} min` : `${sent.length} records`, '1 record, times within a minute, a 1 minute break')
  t.shown('and nothing is waiting any more', !(await seek(p, 'clock-waiting').count()) && (await seek(p, 'clock-button', { action: 'in' }).count()) > 0, (await seek(p, 'clock-waiting').count()) ? 'still waiting' : 'nothing waiting', 'nothing waiting, clocked out')
  t.measured(`worker kept after 5 opens: ${worker.there ? 'yes' : 'no'}; opened with no signal: ${home && schedule ? 'yes' : 'no'}; ${weeks} of 4 weeks; ${kept} taps kept, ${sent.length} record stored`)
}
