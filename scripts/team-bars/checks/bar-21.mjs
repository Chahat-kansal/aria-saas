// Bar 21 — exceptions: one row per person with plain-word flags and amounts, including people rostered who never clocked in.
// A missed clock-out is fixed in 2 clicks.
// Written so far: how many of the 12 problems seeded into last week are shown, each against the right person and day, in plain words with
// its amount. The seed's answer key (GET /__shop) says who they are; the screen is the manager's Timesheets page for that week.
const span = m => { const h = Math.floor(m / 60), r = m % 60; return h ? (r ? [`${h}h ${r}m`, `${h} h ${r} min`, `${h} hour${h > 1 ? 's' : ''} ${r} min`, `${h}:${String(r).padStart(2, '0')}`, `${m} min`] : [`${h}h`, `${h} hour`, `${m} min`]) : [`${m} min`, `${m} minute`, `${m}m`] }
const WORDS = {
  missed_clock_out: /never clocked out|did(n.t| not) clock out|no clock.?out|missed (the |a )?clock.?out|forgot to clock out/i,
  late_in: /late/i, early_out: /early|before the rostered/i, long_break: /break/i, extra_time: /after the rostered|extra|over(time)?|past|longer/i,
  never_clocked_in: /never clocked in|did(n.t| not) clock in|not clocked in|no clock.?in|did(n.t| not) (turn|show) up|no.show|absent/i,
  no_roster: /not (on|rostered)|no (rostered )?shift|un.?rostered|was not on the (published )?roster/i,
}
const KIND = { missed_clock_out: 'missed clock-out', late_in: 'late in', early_out: 'early out', long_break: 'long break', extra_time: 'unapproved extra time', never_clocked_in: 'rostered and never clocked in', no_roster: 'clocked with no roster' }
const dayWords = d => { const x = new Date(d + 'T12:00:00Z'); return [x.toLocaleDateString('en-AU', { weekday: 'short', timeZone: 'UTC' }), String(x.getUTCDate())] }

export default async function (t) {
  const { db, key } = t, problems = key.problems, from = key.last_week_start
  // ── stored: each seeded problem really is in the data. Read from a day early: the venue's Monday starts before UTC's. ──
  const sheets = await db.rows('pos_timesheets', `&clock_in=gte.${new Date(Date.parse(from + 'T00:00:00Z') - 86400000).toISOString()}&order=clock_in`), roster = (await db.rows('pos_rosters', `&week_start=eq.${from}`))[0]
  const venueDay = iso => new Date(iso).toLocaleDateString('en-CA', { timeZone: key.timezone })
  let there = 0
  for (const x of problems) {
    const mine = sheets.filter(s => s.staff_member_id === x.staff_member_id && venueDay(s.clock_in) === x.date), shift = (roster?.shifts ?? []).find(s => s.staff_member_id === x.staff_member_id && s.start_time?.slice(0, 10) === x.date)
    const ok = x.kind === 'never_clocked_in' ? !!shift && !mine.length : x.kind === 'no_roster' ? !shift && mine.length === 1 : x.kind === 'missed_clock_out' ? !!shift && mine.length === 1 && !mine[0].clock_out : !!shift && mine.length === 1 && mine[0].id === x.sheet_id
    if (ok) there++
  }
  t.stored('the 12 seeded problems are in the stored clock data and roster of last week', problems.length === 12 && there === 12, `${there} of ${problems.length}`, '12 of 12')

  const w = await t.open(), p = w.p, check = () => p.getByRole('region', { name: 'Timesheet check' })
  await t.sabotage('one flagged timesheet is taken out of what the screen is sent', () => p.route('**/api/staff/timesheets/review**', async route => {
    try {
      const r = await route.fetch(), j = await r.json().catch(() => null); if (!j || route.request().method() !== 'GET') return await route.fulfill({ response: r })
      const gone = problems.find(x => x.sheet_id && (j.look ?? []).includes(x.sheet_id))?.sheet_id
      if (gone) { j.look = j.look.filter(id => id !== gone); j.sheets = (j.sheets ?? []).filter(s => s.id !== gone) }
      await route.fulfill({ response: r, json: j })
    } catch { await route.abort().catch(() => {}) } // the page was closed while this was in the air
  }))
  await w.go('/dashboard/staff/timesheets?week=' + from)
  const ready = async () => { await check().waitFor({ timeout: 240000 }); await p.waitForTimeout(2500) }
  await ready(); await t.reload(w, ready)
  await t.shot(w, 'last-week')

  // ── on the screen: every listed item under "to look at", then each seeded problem looked for among them ──
  const items = await check().locator('li').evaluateAll(l => l.map(x => x.innerText.replace(/\s+/g, ' ').trim()))
  const heading = (await check().locator('h2').innerText()).replace(/\s+/g, ' ')
  let shown = 0; const used = new Set(), kinds = {}
  for (const x of problems) {
    const [wd, dom] = dayWords(x.date), amount = x.minutes ? span(x.minutes) : null
    const hit = items.findIndex(i => i.includes(x.name) && i.includes(wd) && new RegExp(`\\b${dom}\\b`).test(i) && WORDS[x.kind].test(i) && (!amount || amount.some(a => i.includes(a))))
    const ok = hit >= 0; if (ok) { shown++; used.add(hit) }
    kinds[x.kind] = (kinds[x.kind] ?? 0) + (ok ? 1 : 0)
    t.shown(`shown: ${x.name}, ${KIND[x.kind]} (${x.words})`, ok, ok ? 'in the list, in words' + (amount ? ', with the amount' : '') : items.some(i => i.includes(x.name)) ? 'the person is listed, but not for this' : 'not in the list')
  }
  const strangers = items.filter((_, i) => !used.has(i))
  t.shown('nothing is flagged that was not seeded', strangers.length === 0, strangers.length ? `${strangers.length} more: ${strangers.map(s => s.slice(0, 70)).join(' / ')}` : 'no others', 'no others')
  t.todo('one row per person, with the amounts')
  t.todo('a missed clock-out is fixed in 2 clicks')
  const missed = Object.entries(kinds).filter(([, n]) => n === 0).map(([k]) => KIND[k])
  t.note(`The page heading reads "${heading}".`)
  t.measured(`${shown} of 12 seeded problems shown${missed.length ? ` (none shown for: ${missed.join(', ')})` : ''}`)
}
