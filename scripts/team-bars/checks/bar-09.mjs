// Bar 9 — a shift can hold work, a break and a change of job, and the job change changes the cost.
// One stored draft shift is opened, given a break and a change of job, and followed into the stored week and back onto the screen.
import { must, sel, openRoster, saveDraft, seedDraft, weekShifts, addDays, person, menuPick } from '../lib.mjs'

export default async function (t) {
  const { db, key } = t, W = addDays(key.week_start, 7), kofi = person(t.staff, 'Kofi'), tue = addDays(W, 1)
  const made = await seedDraft(db, key, W, [{ who: kofi, day: tue, start: '14:00', end: '22:00', brk: 0, area: 1 }])
  t.stored('a plain 8-hour shift with no break and one job is stored to work on', (await weekShifts(db, W)).length === 1 && !(await weekShifts(db, W))[0].parts, '1 shift, no parts', '1 shift, no parts')
  const w = await t.open(), p = w.p, chip = () => p.locator(sel('shift-chip', { 'shift-id': made[0].id })).first()
  await openRoster(w, W, 'person')
  await must(p, 'shift-chip', { 'shift-id': made[0].id })
  await menuPick(p, chip(), 'edit')
  const panel = (await must(p, 'shift-panel')).first(), cost = async () => (await must(panel, 'shift-cost')).first().getAttribute('data-cents')
  const before = await cost()
  await (await must(panel, 'shift-add-part', { kind: 'break' })).first().click(); await p.waitForTimeout(300)
  await (await must(panel, 'shift-add-part', { kind: 'job-change' })).first().click(); await p.waitForTimeout(300)
  const jobs = await must(panel, 'shift-part-job'), last = jobs.last(), first = await jobs.first().inputValue()
  const other = (await last.locator('option').evaluateAll(o => o.map(x => x.value))).filter(v => v && v !== first).pop()
  await last.selectOption(other); await p.waitForTimeout(800)
  const after = await cost()
  await (await must(panel, 'shift-panel-done')).first().click(); await saveDraft(p)
  await t.sabotage('the stored shift is put back to one plain part after it was saved', async () => { const r = (await db.rows('pos_rosters', `&week_start=eq.${W}`))[0]; await db.patch('pos_rosters', `id=eq.${r.id}`, { shifts: r.shifts.map(({ parts: _p, ...s }) => ({ ...s, break_minutes: 0 })) }) })
  const s = (await weekShifts(db, W)).find(x => x.id === made[0].id), parts = s?.parts ?? [], work = parts.filter(x => x.kind === 'work'), jobOf = x => x.job_id ?? x.area_id ?? x.job ?? null
  t.stored('the stored shift holds work, a break, and work in another job', work.length >= 2 && parts.some(x => x.kind === 'break') && new Set(work.map(jobOf)).size >= 2 && Number(s.break_minutes) > 0, parts.length ? parts.map(x => `${x.kind} ${x.min}${x.kind === 'work' ? ' (' + (x.area_name ?? x.job_name ?? jobOf(x)) + ')' : ''}`).join(', ') : 'no parts stored', 'work, break, work in a second job')
  t.stored('changing the job changed the cost, and both costs are known', !isNaN(Number(before)) && !isNaN(Number(after)) && Number(before) > 0 && Number(after) !== Number(before), `$${(Number(before) / 100).toFixed(2)} before, ${isNaN(Number(after)) ? after : '$' + (Number(after) / 100).toFixed(2)} after`, 'two different known costs')
  await t.reload(w, async () => { await must(p, 'roster-grid', {}, 240000); await p.waitForTimeout(2000) })
  await menuPick(p, chip(), 'edit'); await t.shot(w, 'parts')
  const shown = await (await must(p, 'shift-part')).evaluateAll(x => x.map(e => ({ kind: e.getAttribute('data-kind'), job: e.getAttribute('data-job'), min: Number(e.getAttribute('data-min')) })))
  t.shown('after a reload the panel shows the same parts as stored, in order', shown.length === parts.length && shown.every((x, i) => x.kind === parts[i].kind && x.min === parts[i].min), shown.map(x => `${x.kind} ${x.min}`).join(', ') || 'no parts shown', parts.map(x => `${x.kind} ${x.min}`).join(', '))
  const words = (await chip().innerText()).replace(/\s+/g, ' '), names = work.map(x => x.area_name ?? x.job_name).filter(Boolean)
  t.shown('the cost shown after a reload is the changed one', (await p.locator(sel('shift-cost')).first().getAttribute('data-cents')) === after, `shows ${await p.locator(sel('shift-cost')).first().getAttribute('data-cents')}`, String(after))
  t.note(`The chip reads "${words.slice(0, 60)}"; jobs stored: ${names.join(', ') || 'none named'}.`)
  t.measured(`parts stored: ${parts.map(x => x.kind).join(', ') || 'none'}; cost ${before} to ${after} cents`)
}
