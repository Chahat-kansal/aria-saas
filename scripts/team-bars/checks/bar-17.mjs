// Bar 17 — clock in and out with breaks. The real time is kept to the minute.
// The person is the one staff login the pretend shop has (the first person). Each tap is timed by this script's own clock; what is stored
// and what is shown afterwards must be those real minutes, not rounded ones. The run takes about three minutes because it waits real minutes.
const venueHm = iso => new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Australia/Melbourne', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const sec = ms => `${Math.round(ms / 1000)} s`
const SLACK = 4000, WAIT = 62000

export default async function (t) {
  const { db, key } = t
  const me = (await db.rows('staff_members', '&portal_enabled=eq.true'))[0], name = `${me.first_name} ${me.last_name}`
  const sheets = async () => (await db.rows('pos_timesheets', `&staff_member_id=eq.${me.id}&order=clock_in.desc`))
  const before = await sheets()
  t.stored('nobody is on the clock for this person at the start', before.every(s => s.clock_out), `${before.filter(s => !s.clock_out).length} open`, '0 open')

  const w = await t.open(), p = w.p
  const btn = n => p.getByRole('button', { name: n }), see = x => p.getByText(x).first().waitFor({ timeout: 60000 })
  /** One tap, and the moments just before it and just after the screen answered. */
  const tap = async (label, then) => { const b = btn(label).first(); await b.waitFor({ timeout: 240000 }); await b.scrollIntoViewIfNeeded(); const from = Date.now(); await b.click(); await see(then); return { from, to: Date.now() } }
  const within = (iso, x) => !!iso && Date.parse(iso) >= x.from - SLACK && Date.parse(iso) <= x.to + SLACK

  await w.go('/staff/portal')
  const tin = await tap('Clock in', /Working since/); await t.shot(w, '1-clocked-in')
  await p.waitForTimeout(WAIT)
  const tb = await tap('Start break', /On a break since/)
  await p.waitForTimeout(WAIT)
  const te = await tap('Back to work', /Working since/)
  await p.waitForTimeout(WAIT)
  const tout = await tap('Clock out', /Clocked out at/); await t.shot(w, '2-clocked-out')
  await p.waitForTimeout(1500)

  await t.sabotage('the stored clock-in is rounded back to the quarter hour', async () => {
    const s = (await sheets()).find(x => !before.some(b => b.id === x.id)); if (!s) return
    const at = Date.parse(s.clock_in), q = 15 * 60000, round = Math.floor(at / q) * q
    await db.patch('pos_timesheets', `id=eq.${s.id}`, { clock_in: new Date(at - round < 120000 ? round - q : round).toISOString() })
  })

  // ── stored ──
  const made = (await sheets()).filter(x => !before.some(b => b.id === x.id)), s = made[0]
  t.stored('one new clock record was stored', made.length === 1, `${made.length} new`, '1')
  if (!s) { t.measured('no clock record was stored'); return }
  const brk = (Array.isArray(s.allowances) ? s.allowances : []).filter(e => e?.type === 'break'), real = te.from - tb.from
  t.stored('the stored clock-in is the real minute of the tap', within(s.clock_in, tin), `stored ${venueHm(s.clock_in)}:${String(new Date(s.clock_in).getUTCSeconds()).padStart(2, '0')}, tapped ${venueHm(new Date(tin.from).toISOString())}:${String(new Date(tin.from).getUTCSeconds()).padStart(2, '0')}`, 'the same minute')
  t.stored('the stored clock-out is the real minute of the tap', within(s.clock_out, tout), `stored ${s.clock_out ? venueHm(s.clock_out) : 'none'}, tapped ${venueHm(new Date(tout.from).toISOString())}`, 'the same minute')
  t.stored('one break is stored, with its real start and end', brk.length === 1 && within(brk[0].start, tb) && within(brk[0].end, te), brk.length === 1 ? `started ${brk[0].start ? venueHm(brk[0].start) : 'none'}, ended ${brk[0].end ? venueHm(brk[0].end) : 'none'}` : `${brk.length} breaks stored`, `started ${venueHm(new Date(tb.from).toISOString())}, ended ${venueHm(new Date(te.from).toISOString())}`)
  t.stored('the stored break minutes are the real minutes it took', Math.abs(Number(s.break_minutes) * 60000 - real) < 60000, `${s.break_minutes} min stored, the break really took ${sec(real)}`, 'within a minute of the truth')
  const paid = s.clock_out ? (Date.parse(s.clock_out) - Date.parse(s.clock_in)) / 3600000 - (Number(s.break_minutes) || 0) / 60 : null
  t.stored('the stored hours are the minutes worked, not a rounded figure', paid !== null && Math.abs(Number(s.hours_worked) - paid) <= 0.011, `${s.hours_worked} h stored, ${paid === null ? 'unknown' : paid.toFixed(2)} h by the stored times`, 'equal to 2 decimal places')

  // ── on the screen after a reload: the person's own page, then the manager's timesheets ──
  const inHm = venueHm(new Date(tin.from).toISOString()), outHm = venueHm(new Date(tout.from).toISOString()), near = (a, b) => Math.abs((+a.slice(0, 2) * 60 + +a.slice(3)) - (+b.slice(0, 2) * 60 + +b.slice(3))) <= 0
  await t.reload(w, () => btn('Clock in').first().waitFor({ timeout: 240000 })); await p.waitForTimeout(1500)
  // "Every shift" on the person's home page is where they see what they clocked.
  await p.getByRole('link', { name: 'Every shift' }).first().click(); await p.waitForURL(/\/staff\/portal\/timesheets/, { timeout: 240000 }); await p.waitForTimeout(6000)
  const mine = (await p.evaluate(() => document.body.innerText)).replace(/\s+/g, ' '); await t.shot(w, '3-my-hours')
  // My hours writes them on two lines, "Clocked in 12:57 pm" and "Clocked out 1 pm"; the older page wrote "12:57 to 13:00".
  const h24 = (x, ap) => { let [h, m] = x.split(':'); h = +h % (ap ? 12 : 24) + (ap === 'pm' ? 12 : 0); return `${String(h).padStart(2, '0')}:${m ?? '00'}` }
  const lines = [...mine.matchAll(/Clocked in (\d{1,2}(?::\d{2})?)(?: ([ap]m))?(?: (?!Clocked in)\S+){0,3}? Clocked out (\d{1,2}(?::\d{2})?)(?: ([ap]m))?/g)].map(m => [h24(m[1], m[2]), h24(m[3], m[4])])
  const pair = [...lines, ...[...mine.matchAll(/(\d{1,2}[:.]\d{2})\s*(am|pm)?\s*(?:–|-|to)\s*(\d{1,2}[:.]\d{2})\s*(am|pm)?/gi)].map(m => { const to24 = (x, ap) => { let [h, mi] = x.replace('.', ':').split(':').map(Number); if (ap && /pm/i.test(ap) && h < 12) h += 12; if (ap && /am/i.test(ap) && h === 12) h = 0; return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}` }; return [to24(m[1], m[2] ?? m[4]), to24(m[3], m[4])] })]
  t.shown('the person sees the shift with its real start and finish minutes', pair.some(([a, b]) => near(a, inHm) && near(b, outHm)), pair.length ? `times on their "Every shift" page: ${pair.slice(0, 8).map(x => x.join(' to ')).join('; ')}` : 'no start and finish pair found on their "Every shift" page', `${inHm} to ${outHm}`)
  await w.go('/dashboard/staff/timesheets?week=' + key.week_start)
  await p.getByText(name).first().waitFor({ timeout: 240000 }).catch(() => {}); await p.waitForTimeout(2500); await t.shot(w, '4-manager-timesheets')
  const all = (await p.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ')
  t.shown('the manager sees the same real minutes on the timesheets page', all.includes(inHm) && all.includes(outHm) && all.includes(name), `${name}: ${all.includes(inHm) ? inHm : 'start not found'} and ${all.includes(outHm) ? outHm : 'finish not found'}`, `${inHm} and ${outHm}`)
  t.measured(`clocked in ${inHm}, break ${sec(real)}, out ${outHm}: stored in ${venueHm(s.clock_in)}, out ${s.clock_out ? venueHm(s.clock_out) : 'none'}, break ${s.break_minutes} min, ${s.hours_worked} h`)
}
