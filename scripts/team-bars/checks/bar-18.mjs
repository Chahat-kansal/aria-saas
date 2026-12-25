// Bar 18 — find cover: from a shift, one click opens who can come, with phone number, hours against agreed hours, whether it causes
// overtime, and cost. Tap to call on a phone.
// The shift is a Saturday morning one this week. The list is judged against what is stored: nobody already working then, nobody on
// approved leave that day, nobody who said they can't; and each person's phone, rostered hours and agreed hours.
import { must, sel, openRoster, weekShifts, addDays, person } from '../lib.mjs'

export default async function (t) {
  const { db, key } = t, W = key.week_start, sat = addDays(W, 5), shifts = await weekShifts(db, W), ayesha = person(t.staff, 'Ayesha')
  const shift = shifts.find(s => s.staff_member_id === ayesha.id && s.start_time.slice(0, 10) === sat)
  const leave = (await db.rows('staff_leave', '&status=eq.approved')).filter(l => l.start_date <= sat && l.end_date >= sat).map(l => l.staff_id), cant = (await db.rows('staff_availability')).filter(a => (a.specific_date ? a.specific_date === sat : a.day_of_week === 6) && (!a.unavailable_from || (a.unavailable_from.slice(0, 5) < shift.end_time.slice(11, 16) && (a.unavailable_until ?? '23:59').slice(0, 5) > shift.start_time.slice(11, 16)))).map(a => a.staff_member_id)
  const busy = shifts.filter(s => s.id !== shift.id && s.start_time < shift.end_time && s.end_time > shift.start_time).map(s => s.staff_member_id), out = new Set([...leave, ...cant, ...busy, ayesha.id])
  const hours = id => +shifts.filter(s => s.staff_member_id === id).reduce((n, s) => n + Number(s.hours), 0).toFixed(2)
  t.stored('the shift is stored, and so is who is working, on leave or unavailable then', !!shift && out.size > 5, `${shift.start_time.slice(11, 16)} to ${shift.end_time.slice(11, 16)} on ${sat}; ${out.size} people cannot come`, 'a shift, and more than 5 who cannot')
  await t.sabotage('every stored phone number is wiped after the expected list was read', async () => { for (const s of t.staff) await db.patch('staff_members', `id=eq.${s.id}`, { mobile: null }) })
  const w = await t.open(), p = w.p, phone = t.size === 'phone'
  await openRoster(w, W, phone ? undefined : 'person')
  await t.reload(w, async () => { await must(p, 'roster-grid', {}, 240000); await p.waitForTimeout(2000) })
  if (phone) await (await must(p, 'roster-day-heading', { day: sat })).first().click().catch(() => {})
  const chip = (await must(p, 'shift-chip', { 'shift-id': shift.id })).first(); await chip.scrollIntoViewIfNeeded(); if (!phone) await chip.hover()
  await (await must(chip, 'shift-cover-button')).first().click() // the one click
  await must(p, 'cover-person', {}, 15000); await p.waitForTimeout(800); await t.shot(w, 'who-can-come')
  const list = await p.locator(sel('cover-person')).evaluateAll(r => r.map(x => ({ id: x.getAttribute('data-staff-id'), hours: x.getAttribute('data-hours'), agreed: x.getAttribute('data-agreed'), overtime: x.getAttribute('data-overtime'), cost: x.getAttribute('data-cost-cents'), phone: (x.querySelector('[data-testid="cover-phone"]')?.textContent ?? '').replace(/\D/g, ''), call: x.querySelector('[data-testid="cover-call"]')?.getAttribute('href') ?? null })))
  const wrongly = list.filter(x => out.has(x.id))
  t.shown('one click from the shift lists people, and nobody on it is working, on leave or unavailable then', list.length >= 3 && wrongly.length === 0, `${list.length} people; ${wrongly.length} of them cannot come${wrongly[0] ? ' (' + t.staff.find(s => s.id === wrongly[0].id)?.first_name + ')' : ''}`, '3 or more, 0 who cannot')
  const by = id => t.staff.find(s => s.id === id), digits = s => String(s ?? '').replace(/\D/g, '')
  const okPhone = list.filter(x => x.phone && x.phone === digits(by(x.id)?.mobile)).length, okHours = list.filter(x => Math.abs(Number(x.hours) - hours(x.id)) <= 0.05).length
  const okAgreed = list.filter(x => { const a = by(x.id)?.custom_fields?.hr?.week_hours ?? null; return a === null ? x.agreed === 'unknown' : Number(x.agreed) === a }).length
  t.shown("each person's phone number is the stored one", list.length > 0 && okPhone === list.length, `${okPhone} of ${list.length}`, 'all')
  t.shown("each person's hours this week and agreed hours are the stored ones", list.length > 0 && okHours === list.length && okAgreed === list.length, `hours ${okHours} of ${list.length}, agreed ${okAgreed} of ${list.length}`, 'all')
  const len = Number(shift.hours), okOver = list.filter(x => { const p0 = by(x.id); return p0?.employment_type === 'full_time' ? x.overtime === (hours(x.id) + len > 38 ? 'yes' : 'no') : ['yes', 'no'].includes(x.overtime) }).length
  t.shown('each says yes or no to overtime (for a full-timer: yes when the shift takes them past 38 hours), and a known cost', list.length > 0 && okOver === list.length && list.every(x => Number(x.cost) > 0), `overtime right for ${okOver} of ${list.length}; cost known for ${list.filter(x => Number(x.cost) > 0).length} of ${list.length}`, 'all')
  if (phone) t.shown('on a phone each has a call link to that number', list.length > 0 && list.every(x => x.call && x.call.startsWith('tel:') && digits(x.call).endsWith(digits(by(x.id)?.mobile).slice(-9))), `${list.filter(x => x.call?.startsWith('tel:')).length} of ${list.length} have a call link`, 'all')
  t.measured(`${list.length} people offered, ${wrongly.length} who cannot come; phone right ${okPhone}, hours right ${okHours}, agreed right ${okAgreed} of ${list.length}`)
}
