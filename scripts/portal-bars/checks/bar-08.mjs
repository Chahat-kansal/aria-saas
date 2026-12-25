// Bar 8 — clock in, break, back, out in 1 tap each, stored to the minute. Location: the reason is shown, and the phone is asked only at the tap.
import { go, must, PAGES, phone, reload, sel, text } from '../lib.mjs'

export default async function (t) {
  const { db, me, boss } = t, had = new Set((await db.rows('pos_timesheets', `&staff_member_id=eq.${me.id}`)).map(s => s.id)), w = await phone(t), p = w.p, times = {}, mine = async () => (await db.rows('pos_timesheets', `&staff_member_id=eq.${me.id}`)).filter(s => !had.has(s.id))
  await go(w, PAGES.home); const one = []
  for (const [a, then, wait] of [['in', 'working', 0], ['break_start', 'on_break', 62000], ['break_end', 'working', 0], ['out', 'out', 0]]) {
    const b = (await must(p, 'clock-button', { action: a })).first(); times[a] = Date.now(); await b.click(); const ok = await p.locator(sel('clock-state', { state: then })).first().waitFor({ timeout: 10000 }).then(() => true, () => false); if (ok) one.push(a); else { t.note(`after "${a}": ${(await text(p.locator('main'))).slice(0, 140)}`); break } if (wait) await p.waitForTimeout(wait)
  }
  await t.sabotage('the stored finish is moved 10 minutes', async () => { const s = (await mine())[0]; if (s) await db.patch('pos_timesheets', `id=eq.${s.id}`, { clock_out: new Date(Date.parse(s.clock_out ?? s.clock_in) + 600000).toISOString() }) })
  const s = (await mine())[0], near = (iso, ms) => !!iso && Math.abs(Date.parse(iso) - ms) < 60000
  t.stored('one tap each: in, break, back, out', one.length === 4, one.join(', ') || 'none', 'in, break_start, break_end, out')
  t.stored('stored to the minute', !!s && near(s.clock_in, times.in) && near(s.clock_out, times.out ?? 0) && Number(s.break_minutes) === 1, s ? `in ${s.clock_in.slice(11, 16)}, out ${s.clock_out?.slice(11, 16) ?? 'none'} UTC, break ${s.break_minutes} min` : 'nothing stored', 'the times of the taps, 1 minute break')
  await reload(t, w, 1200); t.shown('after a reload it says I am clocked out', (await p.locator(sel('clock-state')).first().getAttribute('data-state')) === 'out', await text(p.locator(sel('clock-state')).first()), 'out')

  // ── a shop that checks location: a phone that counts every time it is asked where it is ──
  await boss('PATCH', '/api/staff/app-settings', { location: true, lat: -37.8136, lng: 144.9631, radius_m: 200 })
  const x = await phone(t), q = x.p; await q.addInitScript(() => { window.__asked = 0; const g = navigator.geolocation, real = g.getCurrentPosition.bind(g), seen = g.watchPosition.bind(g); g.getCurrentPosition = (...a) => { window.__asked++; real(...a) }; g.watchPosition = (...a) => { window.__asked++; return seen(...a) } })
  await go(x, PAGES.home, 3000); const before = await q.evaluate(() => window.__asked), early = await q.locator(sel('location-why')).count()
  await (await must(q, 'clock-button', { action: 'in' })).first().click(); const why = (await must(q, 'location-why')).first(), words = await text(why)
  t.shown('the reason for asking is shown at the tap, and not before', early === 0 && /location|where/i.test(words) && words.length > 40, words.slice(0, 140), 'why, at the tap')
  await q.getByRole('button', { name: /agree/i }).first().click(); await q.waitForTimeout(3500); const after = await q.evaluate(() => window.__asked)
  t.stored('the phone is asked where it is only at the tap', before === 0 && after === 1, `${before} times on opening, ${after} at the tap`, '0, then 1')
  t.measured(`${one.length} of 4 taps; break ${s?.break_minutes ?? 'none'} min stored; location asked ${before} times before the tap, ${after} at it`)
}
