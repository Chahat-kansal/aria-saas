// Bar 22 — the timecard: one person's week on one screen. Rostered, in, out, break, daily total, totals by pay type, leave balances,
// every edit kept with who and why. Printable.
// The person is the one with a staff login (the first person), so the leave balance can be set beside what they see on their own phone.
import { must, sel, openTimecard, sheetsOf, weekShifts, venueHm, venueYmd, person } from '../lib.mjs'

const WHY = 'Came in late, told the duty manager'
export default async function (t) {
  const { db, key } = t, W = key.last_week_start, me = (await db.rows('staff_members', '&portal_enabled=eq.true'))[0]
  const before = await sheetsOf(db, key, me.id, W), shifts = (await weekShifts(db, W)).filter(s => s.staff_member_id === me.id)
  t.stored('the person has 5 rostered shifts and 5 finished clock records in that week', before.length === 5 && shifts.length === 5 && before.every(s => s.clock_out), `${shifts.length} shifts, ${before.length} records`, '5 and 5')
  const w = await t.open(), p = w.p
  // What they see on their own phone, for the balance.
  await w.go('/staff/portal'); await p.getByText(/annual leave/i).first().waitFor({ timeout: 240000 }).catch(() => {})
  const theirs = ((await p.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').match(/([\d.]+) days annual leave/) ?? [])[1] ?? null
  let card = await openTimecard(w, me.id, W)
  // ── one change, with a reason: Tuesday's start ──
  const tue = before[1], day = venueYmd(tue.clock_in, key.timezone), old = venueHm(tue.clock_in, key.timezone)
  await (await must(card, 'timecard-edit', { day })).first().click()
  await (await must(p, 'timecard-edit-in')).first().fill('08:10'); await (await must(p, 'timecard-edit-reason')).first().fill(WHY); await (await must(p, 'timecard-edit-save')).first().click(); await p.waitForTimeout(1500)
  await t.sabotage('the stored start is put back to what it was after the change was saved', () => db.patch('pos_timesheets', `id=eq.${tue.id}`, { clock_in: tue.clock_in }))
  const after = await sheetsOf(db, key, me.id, W), now = after.find(s => s.id === tue.id)
  t.stored("the changed start is stored on that day's record", !!now && venueHm(now.clock_in, key.timezone) === '08:10', now ? `start stored as ${venueHm(now.clock_in, key.timezone)} (was ${old})` : 'the record is gone', '08:10')
  t.stored('the reason is stored word for word', JSON.stringify(now ?? {}).includes(WHY) || JSON.stringify(await db.rows('timesheet_edits').catch(() => [])).includes(WHY), JSON.stringify(now ?? {}).includes(WHY) ? 'on the record' : 'not found on the record or in an edits table', 'kept')

  await t.reload(w, async () => { await must(p, 'timecard', { 'staff-id': me.id }, 240000); await p.waitForTimeout(1500) })
  await t.shot(w, 'timecard'); card = p.locator(sel('timecard', { 'staff-id': me.id })).first()
  const val = async (inside, name) => inside.locator(sel(name)).evaluateAll(e => e.map(x => x.getAttribute('data-value')))
  // ── each day against what is stored ──
  let right = 0; const wrong = []
  for (const s of after) {
    const d = venueYmd(s.clock_in, key.timezone), el = card.locator(sel('timecard-day', { day: d })).first(), sh = shifts.find(x => x.start_time.slice(0, 10) === d)
    const got = { rostered: (await val(el, 'timecard-rostered'))[0], in: (await val(el, 'timecard-in'))[0], out: (await val(el, 'timecard-out'))[0], brk: (await val(el, 'timecard-break'))[0], total: (await val(el, 'timecard-total'))[0] }
    const want = { rostered: `${sh.start_time.slice(11, 16)}-${sh.end_time.slice(11, 16)}`, in: venueHm(s.clock_in, key.timezone), out: venueHm(s.clock_out, key.timezone), brk: String(s.break_minutes), total: (+(((Date.parse(s.clock_out) - Date.parse(s.clock_in)) / 60000 - s.break_minutes) / 60).toFixed(2)) }
    const ok = got.rostered === want.rostered && got.in === want.in && got.out === want.out && Number(got.brk) === Number(want.brk) && Math.abs(Number(got.total) - want.total) <= 0.011
    if (ok) right++; else if (wrong.length < 2) wrong.push(`${d}: shows ${JSON.stringify(got)}, stored ${JSON.stringify(want)}`)
  }
  const days = await card.locator(sel('timecard-day')).count()
  t.shown('all 7 days are there, and each worked day shows rostered, in, out, break and total as stored', days === 7 && right === after.length, `${days} days, ${right} of ${after.length} worked days right${wrong.length ? '; ' + wrong.join('; ') : ''}`, `7 days, ${after.length} of ${after.length}`)
  const box = await card.boundingBox(), fits = !!box && box.y >= 0 && box.y + box.height <= t.viewport.height && (await p.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1))
  t.shown('the whole week is on one screen at 1366x768, with no scrolling', fits, box ? `the timecard runs from ${Math.round(box.y)} to ${Math.round(box.y + box.height)}px of ${t.viewport.height}` : 'not on screen', 'inside the screen')
  // ── totals by pay type ──
  const lines = await card.locator(`${sel('pay-line')}:not([data-day])`).evaluateAll(l => l.map(x => ({ type: x.getAttribute('data-type'), hours: Number(x.getAttribute('data-hours')), rate: x.getAttribute('data-rate-cents'), cents: x.getAttribute('data-cents'), words: x.innerText.replace(/\s+/g, ' ') })))
  const worked = +after.reduce((n, s) => n + ((Date.parse(s.clock_out) - Date.parse(s.clock_in)) / 60000 - s.break_minutes) / 60, 0).toFixed(2), summed = +lines.filter(l => !['missed_meal', 'leave'].includes(l.type)).reduce((n, l) => n + l.hours, 0).toFixed(2)
  t.shown('the week totals by pay type add up to the hours worked, each with a rate and an amount', lines.length > 0 && Math.abs(summed - worked) <= 0.03 && lines.every(l => l.rate && l.cents), lines.length ? `${lines.map(l => `${l.type} ${l.hours}`).join(', ')} = ${summed} h; worked ${worked} h` : 'no totals by pay type', `${worked} h`)
  // ── leave balance, the same figure the person sees ──
  const bal = await card.locator(sel('timecard-balance', { 'leave-type': 'annual' })).first().getAttribute('data-days').catch(() => null)
  t.shown('the annual leave balance is on the timecard and equals what the person sees on their phone', bal !== null && theirs !== null && Math.abs(Number(bal) - Number(theirs)) < 0.011, `timecard ${bal ?? 'none'}, their phone ${theirs ?? 'not found'} days`, 'the same')
  // ── the edit, kept with who and why ──
  const hist = await card.locator(sel('timecard-history-row')).evaluateAll(r => r.map(x => x.innerText.replace(/\s+/g, ' ')))
  const kept = hist.find(h => h.includes(WHY))
  t.shown('the change is kept with who made it, the old and new time, and the reason', !!kept && /Sam|owner/i.test(kept) && /8[:.]10/.test(kept) && new RegExp(old.replace(/^0/, '0?').replace(':', '[:.]')).test(kept), kept ? `"${kept.slice(0, 110)}"` : `${hist.length} history lines, none with the reason`, `who, ${old}, 08:10 and the reason`)
  // ── printable ──
  await must(card, 'timecard-print')
  await p.emulateMedia({ media: 'print' }); await p.waitForTimeout(400)
  // Hidden for print can be done by display or by visibility; both leave it off the paper. (Only display was looked at: the check's own fault.)
  const print = await p.evaluate(s => { const on = e => { const c = getComputedStyle(e), r = e.getBoundingClientRect(); return c.display !== 'none' && c.visibility === 'visible' && r.width > 0 && r.height > 0 }, c = document.querySelector(s); return { card: !!c && on(c) && c.getBoundingClientRect().width > 300, left: [...document.querySelectorAll('nav, aside, header')].filter(e => !e.closest(s) && !e.contains(c)).filter(e => on(e) || [...e.querySelectorAll('a, button')].some(on)).length } }, sel('timecard', { 'staff-id': me.id }))
  const pages = ((await p.pdf({ preferCSSPageSize: true }).catch(() => Buffer.from(''))).toString('latin1').match(/\/Type\s*\/Page(?!s)/g) ?? []).length
  await p.emulateMedia({ media: 'screen' })
  t.shown('printing shows the timecard and not the menus', print.card && print.left === 0, `timecard ${print.card ? 'prints' : 'does not print'}, ${print.left} menus still on the paper`, 'timecard only')
  t.note(`Printed, it comes to ${pages || 'an unknown number of'} page${pages === 1 ? '' : 's'}.`)
  t.measured(`${right} of ${after.length} days right; fits one screen: ${fits ? 'yes' : 'no'}; pay types add to ${summed} of ${worked} h; balance ${bal ?? 'none'} against ${theirs ?? 'unknown'}; edit kept: ${kept ? 'yes' : 'no'}`)
}
