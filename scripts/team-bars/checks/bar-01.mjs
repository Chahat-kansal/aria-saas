// Bar 1 — sales forecast per day appears with no typing, from the till. Any day can be overwritten. Last week shows forecast beside actual.
// The till's history is the 8 weeks of stored sales. A forecast "from the till" is judged loosely (it has to be within 35% of that weekday's
// average over the last four weeks, because the plan does not fix the method); what was actually sold is judged to the dollar.
import { must, sel, addDays, venueYmd } from '../lib.mjs'

export default async function (t) {
  const { db, key } = t, W = addDays(key.week_start, 7), L = key.last_week_start, days = w0 => Array.from({ length: 7 }, (_, i) => addDays(w0, i))
  const sales = (await db.rows('pos_sales', '&status=eq.completed')), byDay = {}
  for (const s of sales) { const d = venueYmd(s.created_at, key.timezone); byDay[d] = (byDay[d] ?? 0) + Number(s.total_amount) }
  const usual = d => [1, 2, 3, 4].map(k => byDay[addDays(d, -7 * k - 7)] ?? 0).reduce((a, b) => a + b, 0) / 4 // the same weekday, four weeks back from this week
  t.stored('8 weeks of till sales are stored, and no forecast has been typed', sales.length > 7000 && (await db.rows('sales_plans').catch(() => [])).length === 0, `${sales.length} sales, ${(await db.rows('sales_plans').catch(() => ['?'])).length} typed forecasts`, 'over 7,000 sales, 0 typed')
  const w = await t.open(), p = w.p, open = async week => { await w.go('/dashboard/staff/plan?week=' + week); await p.locator(`${sel('sales-plan')}, main`).first().waitFor({ state: 'attached', timeout: 240000 }).catch(() => {}); await must(p, 'sales-plan', { week }, 20000); await p.waitForTimeout(1500) }
  await open(W)
  const read = async () => p.locator(sel('plan-day')).evaluateAll(d => d.map(x => ({ day: x.getAttribute('data-day'), forecast: x.querySelector('[data-testid="plan-forecast"]')?.getAttribute('data-value') ?? null, source: x.querySelector('[data-testid="plan-forecast"]')?.getAttribute('data-source') ?? null, actual: x.querySelector('[data-testid="plan-actual"]')?.getAttribute('data-value') ?? null })))
  const first = await read(), near = d => { const f = Number(first.find(x => x.day === d)?.forecast), u = usual(d); return f > 0 && Math.abs(f - u) / u <= .35 }
  // ── overwrite Wednesday ──
  const wed = addDays(W, 2), box = (await must(p.locator(sel('plan-day', { day: wed })), 'plan-forecast-input')).first()
  await box.fill('12345'); await (await must(p, 'plan-save')).first().click(); await p.waitForTimeout(1500)
  await t.sabotage('the typed forecast is deleted from stored data after it was saved', async () => { for (const r of await db.rows('sales_plans')) await db.del('sales_plans', `id=eq.${r.id}`) })
  const kept = (await db.rows('sales_plans').catch(() => [])).filter(r => JSON.stringify(r).includes(wed))
  t.stored('the typed forecast for Wednesday is stored', kept.length === 1 && /12345/.test(JSON.stringify(kept[0])), kept.length ? JSON.stringify(kept[0]).slice(0, 120) : 'nothing stored for that day', '12345 for that day')
  await t.reload(w, async () => { await must(p, 'sales-plan', {}, 240000); await p.waitForTimeout(1500) }); await t.shot(w, 'next-week')
  const after = await read(), w2 = after.find(x => x.day === wed)
  t.shown('next week shows a forecast for each of the 7 days with nothing typed, near what the till took on that weekday', first.length === 7 && days(W).every(near) && first.every(x => x.source === 'till'), `${days(W).filter(near).length} of 7 days within 35% of the four-week average${first[0] ? ` (Monday ${first[0].forecast}, average ${Math.round(usual(W))})` : ''}`, '7 of 7, all from the till')
  t.shown('after a reload Wednesday shows the typed figure and says it was typed; the other days are still from the till', Number(w2?.forecast) === 12345 && w2?.source === 'typed' && after.filter(x => x.day !== wed).every(x => x.source === 'till'), `Wednesday ${w2?.forecast ?? 'nothing'} (${w2?.source ?? 'no source'})`, '12345, typed')
  await open(L); await t.shot(w, 'last-week')
  const last = await read(), exact = days(L).filter(d => Math.abs(Number(last.find(x => x.day === d)?.actual) - (byDay[d] ?? 0)) < 1).length
  t.shown('last week shows what was really sold each day, to the dollar, beside a forecast', exact === 7 && last.every(x => Number(x.forecast) > 0), `actual right on ${exact} of 7 days; forecast shown on ${last.filter(x => Number(x.forecast) > 0).length} of 7`, '7 and 7')
  t.measured(`forecast with no typing on ${days(W).filter(near).length} of 7 days; overwrite stored: ${kept.length ? 'yes' : 'no'}; last week's actual right on ${exact} of 7 days`)
}
