// Bar 2 — each day shows hours needed and a wage target, with rostered hours and cost against them, live.
// This week, on the plan page and then in the roster's "hours and wages" drawer, where a shift is added to see the figures move.
import { must, sel, openRoster, weekShifts, addDays, person, ms } from '../lib.mjs'

export default async function (t) {
  const { db, key } = t, W = key.week_start, shifts = await weekShifts(db, W), days = Array.from({ length: 7 }, (_, i) => addDays(W, i))
  const rostered = d => +shifts.filter(s => s.start_time.slice(0, 10) === d && !s.absent).reduce((n, s) => n + Number(s.hours), 0).toFixed(2)
  t.stored('this week\'s rostered hours are stored for each day', days.every(d => rostered(d) > 50), days.map(d => rostered(d)).join(', '), 'over 50 hours each day')
  await t.sabotage('40 stored shifts of this week are taken away after the expected hours were read', async () => { const r = (await db.rows('pos_rosters', `&week_start=eq.${W}`))[0]; await db.patch('pos_rosters', `id=eq.${r.id}`, { shifts: r.shifts.slice(40) }) })
  const w = await t.open(), p = w.p
  const read = async () => p.locator(sel('plan-day')).evaluateAll(d => d.map(x => { const v = n => x.querySelector(`[data-testid="${n}"]`)?.getAttribute('data-value') ?? null; return { day: x.getAttribute('data-day'), needed: v('plan-hours-needed'), target: v('plan-wage-target'), rostered: v('plan-hours-rostered'), cost: v('plan-cost-rostered') } }))
  const num = v => v !== null && v !== 'unknown' && !isNaN(Number(v))
  await w.go('/dashboard/staff/plan?week=' + W); await p.locator(`${sel('sales-plan')}, main`).first().waitFor({ state: 'attached', timeout: 240000 }).catch(() => {})
  await must(p, 'sales-plan', { week: W }, 20000)
  await t.reload(w, async () => { await must(p, 'sales-plan', {}, 240000); await p.waitForTimeout(1500) }); await t.shot(w, 'plan')
  const plan = await read(), okHours = days.filter(d => Math.abs(Number(plan.find(x => x.day === d)?.rostered) - rostered(d)) <= 0.1).length
  t.shown('each of the 7 days shows hours needed and a wage target, as numbers', plan.length === 7 && plan.every(x => num(x.needed) && Number(x.needed) > 0 && num(x.target) && Number(x.target) > 0), `needed known on ${plan.filter(x => num(x.needed)).length} of 7, wage target known on ${plan.filter(x => num(x.target)).length} of 7`, '7 and 7')
  t.shown('each day shows the rostered hours that are stored, and a known cost', okHours === 7 && plan.every(x => num(x.cost) && Number(x.cost) > 0), `rostered hours right on ${okHours} of 7 days; cost known on ${plan.filter(x => num(x.cost)).length} of 7`, '7 and 7')
  // ── live: on the roster, the same figures move when a shift is added, with nothing saved or reloaded ──
  const sat = addDays(W, 5), ines = person(t.staff, 'Ines')
  await openRoster(w, W, 'person')
  await (await must(p, 'roster-drawer-tab', { tab: 'hours-wages' })).first().click(); await p.waitForTimeout(800)
  const day = p.locator(sel('roster-drawer')).locator(sel('plan-day', { day: sat })).first(), val = async n => (await must(day, n)).first().getAttribute('data-value')
  const h0 = Number(await val('plan-hours-rostered')), c0 = Number(await val('plan-cost-rostered')), sameAsPlan = Math.abs(h0 - Number(plan.find(x => x.day === sat)?.rostered)) <= 0.1
  await (await must((await must(p, 'roster-cell', { 'staff-id': ines.id, day: sat })).first(), 'roster-add')).first().click()
  const box = (await must(p, 'roster-type-shift')).first(); await box.fill('12-4p'); const at = Date.now(); await box.press('Enter')
  const moved = await p.waitForFunction(([s, h]) => Math.abs(Number(document.querySelector(s)?.getAttribute('data-value')) - (h + 4)) < 0.05, [`${sel('roster-drawer')} ${sel('plan-day', { day: sat })} ${sel('plan-hours-rostered')}`, h0], { timeout: 5000, polling: 50 }).then(() => Date.now() - at, () => null)
  // The shift is priced by the server, so the cost follows the hours by a moment: it has 5 seconds from the key press to move. (It was read in the
  // same instant as the hours: the check's own fault.)
  const priced = await p.waitForFunction(([s, c]) => Number(document.querySelector(s)?.getAttribute('data-value')) > c, [`${sel('roster-drawer')} ${sel('plan-day', { day: sat })} ${sel('plan-cost-rostered')}`, c0], { timeout: 5000, polling: 50 }).then(() => Date.now() - at, () => null)
  const c1 = Number(await val('plan-cost-rostered'))
  // The drawer has to say the wage target too, and the same one: in the pictures of run 2 it said unknown while the plan page knew it.
  const wage = await val('plan-wage-target'), planWage = plan.find(x => x.day === sat)?.target
  t.shown('the roster drawer shows the same wage target for the day as the plan page', num(wage) && Math.abs(Number(wage) - Number(planWage)) < 1, `drawer ${wage}, plan ${planWage}`, 'the same known figure')
  t.shown('the roster drawer shows the same rostered hours for the day as the plan page', sameAsPlan, `drawer ${h0}, plan ${plan.find(x => x.day === sat)?.rostered}`, 'the same')
  t.shown('adding a 4-hour shift moves the day\'s rostered hours up by 4 and its cost up, with no save or reload', moved !== null && c1 > c0, moved === null ? `hours stayed at ${h0}` : `${h0} to ${h0 + 4} hours in ${ms(moved)}; cost ${c0} to ${c1}${priced === null ? ' (not within 5 s)' : ' in ' + ms(priced)}`, '+4 hours, cost up')
  t.measured(`needed known ${plan.filter(x => num(x.needed)).length} of 7, wage target known ${plan.filter(x => num(x.target)).length} of 7, rostered right ${okHours} of 7; live on the roster: ${moved === null ? 'no' : 'yes, ' + ms(moved)}`)
}
