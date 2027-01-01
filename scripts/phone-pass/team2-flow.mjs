// TEAM-2 — press the real buttons against the pretend database, at 384px (phone) and 820px (wall tablet).
//   node scripts/phone-pass/team2-flow.mjs --part clock|tablet|inbox|hours|chat|bids|self|wallet|rules|papers|dayline --out <dir> [--base …] [--fake …]   (scripts/phone-pass/start.sh must be running)
// One part per run: each resets the pretend database and sets up what it needs, so a part never depends on another.
// Service workers are blocked here, so "sent when back" is the app's own send, not the browser's background sync.
import { mkdirSync } from 'node:fs'
import chromiumPack from '@sparticuz/chromium'
import { chromium } from 'playwright-core'
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const part = opt('part', 'clock'), out = opt('out', '/tmp/team2-flow'), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399')
mkdirSync(out, { recursive: true })
await fetch(FAKE + '/__reset', { method: 'POST', body: '{}' })
const s = await (await fetch(FAKE + '/__session')).json()
const H = { apikey: 'stub', authorization: 'Bearer stub', 'content-type': 'application/json', prefer: 'return=representation,resolution=merge-duplicates' }
const rows = async (table, q = '') => (await fetch(`${FAKE}/rest/v1/${table}?select=*${q}`, { headers: H })).json()
const put = async (table, body, conflict = '') => { const r = await fetch(`${FAKE}/rest/v1/${table}${conflict ? '?on_conflict=' + conflict : ''}`, { method: 'POST', headers: H, body: JSON.stringify(body) }); if (!r.ok) throw new Error(`set-up write to ${table} refused: ${await r.text()}`) }
const patch = async (table, q, body) => { const r = await fetch(`${FAKE}/rest/v1/${table}?${q}`, { method: 'PATCH', headers: H, body: JSON.stringify(body) }); if (!r.ok) throw new Error(`set-up change to ${table} refused: ${await r.text()}`) }
let b, c, p
// bypassCSP: the app's security header lets a page talk to *.supabase.co only, so the pretend database is refused without it and the dashboard
// has no business to draw. The staff pages read through our own server, which is why they always worked.
async function open(viewport = { width: 384, height: 832 }, bypassCSP = true) {
  await b?.close().catch(() => {})
  b = await chromium.launch({ executablePath: await chromiumPack.executablePath(), args: chromiumPack.args.filter(a => !/disable-web-security|single-process|no-zygote/.test(a)), headless: true })
  c = await b.newContext({ viewport, deviceScaleFactor: 1.5, hasTouch: true, isMobile: true, timezoneId: 'Australia/Perth', locale: 'en-AU', reducedMotion: 'reduce', serviceWorkers: 'block', bypassCSP, permissions: ['geolocation'], geolocation: { latitude: -37.8136, longitude: 144.9631, accuracy: 10 } })
  await c.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(s)).toString('base64url'), url: BASE }])
  await c.route('**/*', r => (/^(data|blob):/.test(r.request().url()) || r.request().url().startsWith(BASE) || r.request().url().startsWith(FAKE) ? r.continue() : r.abort()))
  p = await c.newPage(); p.setDefaultTimeout(45000)
  // The daily brief opens over the dashboard at its own moment; close it the way an owner does, whenever it turns up.
  await p.addLocatorHandler(p.getByRole('button', { name: 'Dismiss for today' }), async b => { await b.click() })
}
let n = 0, bad = 0
const shot = async name => { await p.waitForTimeout(400); await p.screenshot({ path: `${out}/${part}-${String(++n).padStart(2, '0')}-${name}.png` }) }
const onPage = () => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 260)).catch(() => '(page gone)')
const step = async (name, f) => { try { await f(); console.log('ok  ', name) } catch (e) { bad++; console.log('FAIL', name, '::', String(e.message).split('\n')[0], '|| on the page:', await onPage()) } await shot(name.replace(/\W+/g, '-').slice(0, 44)).catch(() => {}) }
const btn = (text, exact = false) => p.getByRole('button', { name: text, exact })
const tap = async (text, nth = 0, exact = false) => { const l = btn(text, exact).nth(nth); await l.scrollIntoViewIfNeeded(); await l.click() }
const see = t => p.getByText(t).first().waitFor()
const gone = t => p.getByText(t).first().waitFor({ state: 'detached' })
const go = path => p.goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 240000 })
const wide = async () => { const w = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); if (w > 1) throw new Error(`page is ${w}px wider than the screen`) }
const small = async () => { const s = await p.evaluate(() => [...document.querySelectorAll('main button, main a[href], main [role=switch]')].filter(e => e.offsetParent && e.getBoundingClientRect().height < 43.5).map(e => `${(e.innerText || e.getAttribute('aria-label') || '?').slice(0, 24)} ${Math.round(e.getBoundingClientRect().height)}px`)); if (s.length) throw new Error('controls under 44px: ' + s.join('; ')) }
const online = async yes => { await c.setOffline(!yes); await p.evaluate(y => window.dispatchEvent(new Event(y ? 'online' : 'offline')), yes) }
const me = (await rows('staff_members', '&portal_enabled=eq.true'))[0], BIZ = me.business_id, first = me.preferred_name || me.first_name
const mySheets = async () => rows('pos_timesheets', `&staff_member_id=eq.${me.id}&order=clock_in.desc`)
const openSheet = async () => (await mySheets()).filter(r => !r.clock_out)
// The made-up team has one person part-way through a shift. Start every part with nobody on the clock.
for (const r of await openSheet()) await patch('pos_timesheets', `id=eq.${r.id}`, { clock_out: new Date(Date.parse(r.clock_in) + 4 * 3600_000).toISOString(), hours_worked: 4, status: 'pending' })

if (part === 'clock') {
  await open()
  await go('/staff/portal')
  await step('phone: home loads with nobody on the clock', async () => { await btn('Clock in').waitFor({ timeout: 240000 }); await wide(); await small() })
  await step('phone: no signal, clock in is kept on the phone', async () => { await online(false); await tap('Clock in'); await see(/Saved on this phone with no signal/); await see(/Working since/); await wide() })
  await step('phone: still no signal, a break and back are kept too, in order', async () => { await tap('Start break'); await see(/On a break since/); await tap('Back to work'); await see(/Saved on this phone with no signal: Clock in .*Break .*/); await see(/Working since/) })
  await step('phone: back in range, all three are sent once and marked offline', async () => {
    await online(true); await gone(/saved on this phone/i); await see(/Working since/)
    const mine = await openSheet()
    if (mine.length !== 1) throw new Error(`expected 1 open timesheet, found ${mine.length}`)
    const all = mine[0].allowances ?? [], off = all.filter(e => e.type === 'offline'), breaks = all.filter(e => e.type === 'break')
    if (off.length !== 3 || off.some(e => !e.device_at || !e.received_at) || breaks.length !== 1 || !breaks[0].end) throw new Error('expected 3 offline entries with both times and one finished break: ' + JSON.stringify(all))
    console.log('     stored:', JSON.stringify(off[0]))
  })
  await step('phone: the same queue sent again changes nothing', async () => {
    await p.evaluate(() => window.dispatchEvent(new Event('online'))); await p.waitForTimeout(1500)
    const mine = await openSheet(); if (mine.length !== 1 || (mine[0].allowances ?? []).filter(e => e.type === 'offline').length !== 3) throw new Error('the queue was applied twice')
  })
  // The owner switches the location check on (written straight to the pretend database; the owner's own switch is in the tablet part).
  await put('agent_settings', { business_id: BIZ, agent_type: 'team_app', enabled: false, config: { clock: { location: true, radius_m: 150, lat: -37.8136, lng: 144.9631, photo: false, version: 2 }, kiosks: [] } }, 'business_id,agent_type')
  await go('/staff/portal')
  await step('phone: the notice is read before the first tap that would take a location', async () => { await btn('Clock out').waitFor({ timeout: 120000 }); await p.waitForTimeout(1500); await tap('Clock out'); await see('Before you clock'); await see(/Only how far that is from work is kept/); await wide(); await small() })
  await step('phone: agree, and the clock-out goes through', async () => { await tap('I agree'); await see(/Clocked out at/) })
  await step('phone: a distance was kept, the place was not', async () => {
    const last = (await mySheets())[0], w = (last.allowances ?? []).find(e => e.type === 'where')
    if (!last.clock_out || !w || w.inside !== true || 'lat' in w || 'lng' in w || !(w.distance_m <= 50)) throw new Error('where entry wrong: ' + JSON.stringify(last.allowances))
    const own = (await rows('staff_members', `&id=eq.${me.id}`))[0].custom_fields?.clock_consent
    if (!own?.agreed_at || own.version !== 2 || !own.notice?.title) throw new Error('the agreement was not kept: ' + JSON.stringify(own))
    console.log('     stored:', JSON.stringify(w))
  })
}

if (part === 'tablet') {
  await open()
  await go('/staff/setup')
  await step('owner: the set-up page', async () => { await see('Staff app set-up'); await see(/Both are off unless you switch them on/); await wide(); await small() })
  await step('owner: set a tablet PIN for someone', async () => { await p.locator('div', { hasText: new RegExp('^' + first) }).getByRole('button', { name: /Set PIN|Change/ }).first().click(); await p.getByLabel('4 to 6 digits').fill('4071'); await tap('Save PIN'); await see(/Tablet PIN set for/) })
  await step('owner: set the venue point and switch the location check on', async () => { await tap('Use where I am now'); await see('Saved. This spot is the venue.'); await p.getByRole('switch', { name: /Location check/ }).click(); await see(/Location check is on/); await see(/The location itself is not kept/); await wide() })
  await step('owner: make this device the wall clock', async () => { await p.setViewportSize({ width: 820, height: 1180 }); await tap('Make this tablet the clock'); await p.waitForURL(/\/staff\/kiosk/, { timeout: 240000 }); await see('Tap your name.'); await wide() })
  const mine = () => p.getByRole('button', { name: new RegExp('^' + first) }).first()
  await step('tablet: a wrong PIN is refused', async () => { await mine().click(); for (const d of '9999') await tap(d, 0, true); await tap('OK', 0, true); await tap('Clock in'); await see('That PIN is not right.') })
  await step('tablet: name, PIN, clock in', async () => { for (const d of '4071') await tap(d, 0, true); await tap('OK', 0, true); await tap('Clock in'); await see(/Clocked in, /) })
  await step('tablet: no connection, a break is kept on the tablet with no PIN asked', async () => {
    await online(false); await p.waitForTimeout(300)
    await mine().click(); if (await btn('OK', true).count()) { for (const d of '4071') await tap(d, 0, true); await tap('OK', 0, true) }
    await tap('Start break'); await see(/Kept on this tablet until the connection is back/); await see(/No connection\. You can still clock/)
  })
  await step('tablet: connection back, the break is sent once and marked "PIN not checked"', async () => {
    await online(true); await gone(/waiting on this tablet to be sent/)
    const o = await openSheet(), all = o[0]?.allowances ?? []
    if (o.length !== 1 || all.filter(e => e.type === 'break').length !== 1 || !all.some(e => e.type === 'offline' && e.pin_checked === false) || all.some(e => e.type === 'where')) throw new Error('expected one open sheet, one break, "PIN not checked" and no location asked of the tablet: ' + JSON.stringify(all))
    console.log('     stored:', JSON.stringify(all))
  })
  await step('owner: the set-up page now shows the tablet and the offline line', async () => { await p.setViewportSize({ width: 384, height: 832 }); await go('/staff/setup'); await see('Wall tablet'); await see(/Clocked offline/); await wide() })
}

if (part === 'inbox') {
  await open()
  await go('/staff/portal/messages')
  await step('staff: notices sit above messages in the inbox', async () => { await p.getByText(/Your roster for the week of/).first().waitFor({ timeout: 240000 }); await wide(); await small() })
  await step('staff: a notice opens the screen it is about', async () => { await p.getByRole('button', { name: /Your roster/ }).first().click(); await p.waitForURL(/\/staff\/portal\/schedule/, { timeout: 240000 }) })
  await go('/staff/portal/availability')
  await step("staff: a can't-work on a rostered day says so, and can be taken back", async () => {
    const shifts = (await rows('pos_rosters', '&published=eq.true')).flatMap(r => r.shifts).filter(x => x.staff_member_id === me.id).map(x => x.start_time.slice(0, 10)).sort()
    const day = shifts.find(d => d > new Date().toISOString().slice(0, 10)) ?? shifts.at(-1)
    await btn('Add a date').waitFor({ timeout: 240000 }); await tap('Add a date'); await p.getByTestId('avail-date').fill(day); await p.getByTestId('avail-date-save').click()
    await see(/You are already rostered on/); await wide(); await p.getByTestId('avail-one-off').first().getByRole('button').first().click(); await see('Taken off.')
  })
  if ((await rows('agent_settings', '&agent_type=eq.team_settings'))[0]?.config?.kiosks?.length) await go('/staff/portal/more') // the PIN shows only where a tablet is set up; the tablet part tests it
  else process.exit(0)
  await step('staff: set a tablet PIN; a weak one is refused in words', async () => { await p.getByLabel(/New PIN/).fill('1234'); await tap('Save', 0, true); await see(/not all the same and not a run like 1234/); await p.getByLabel(/New PIN/).fill('4071'); await tap('Save', 0, true); await see(/Saved\. Use it on the tablet/); await wide() })
}

if (part === 'hours') {
  // The owner asked about the latest finished timesheet (the owner's own button is pressed below, on the dashboard).
  const sheet = (await mySheets()).find(r => r.clock_out)
  await patch('pos_timesheets', `id=eq.${sheet.id}`, { allowances: [{ type: 'query', text: 'Did you stay back to close?', at: new Date().toISOString(), by: 'owner' }] })
  await open()
  await go('/staff/portal/timesheets')
  await step('staff: the question shows on Hours', async () => { await p.getByText(/Your manager asked about/).first().waitFor({ timeout: 240000 }); await see(/Did you stay back to close\?/); await wide(); await small() })
  await step('staff: answer it', async () => {
    await p.getByLabel('Your answer').fill('Yes, the dishwasher flooded.'); await tap('Send my answer'); await gone(/Your manager asked about/)
    const all = (await rows('pos_timesheets', `&id=eq.${sheet.id}`))[0].allowances
    if (all.length !== 2 || all[1].type !== 'query_answer' || all[1].about !== all[0].at) throw new Error('answer not kept beside the question: ' + JSON.stringify(all))
  })
  await go('/staff/portal/messages')
  await step('staff: a new question raises a notice in the inbox', async () => {
    const other = (await mySheets()).filter(r => r.clock_out)[1]
    await patch('pos_timesheets', `id=eq.${other.id}`, { allowances: [{ type: 'query', text: 'Was the break 30 minutes?', at: new Date().toISOString(), by: 'owner' }] })
    await p.reload({ waitUntil: 'domcontentloaded' }); await p.getByText(/Your manager has a question about your hours/).first().waitFor({ timeout: 240000 }); await wide()
  })
  {
    await open()
    await go('/dashboard/staff/timesheets')
    await step('owner: the answer is on the timesheet check, and another person can be asked', async () => {
      await p.getByText(/They answered: “Yes, the dishwasher flooded\.”/).first().waitFor({ timeout: 240000 })
      await p.getByRole('button', { name: /^Ask / }).first().click(); await p.getByPlaceholder(/did you stay back/).fill('Which register were you on?'); await tap('Ask', 0, true); await see(/Their answer will show here/); await wide()
    })
  }
}
if (part === 'chat') {
  await open()
  await go('/staff/portal/chat')
  await step('chat: the list of conversations', async () => { await see('Everyone'); await wide(); await small() })
  await step('chat: say something to everyone', async () => { await tap(/^.?\s*Everyone/); await p.getByLabel('Message', { exact: true }).fill('Milk delivery is at 6 tomorrow'); await tap('Send', 0, true); await see('Milk delivery is at 6 tomorrow'); await wide(); await small() })
  await step('chat: translate one message (saved translation), the original stays', async () => {
    const m = (await rows('staff_messages', '&is_broadcast=eq.true')).find(x => x.sender_id !== me.id && /oat milk/.test(x.body))
    await put('message_translations', { message_id: m.id, lang: 'hi', body: 'ओट मिल्क कम है, दो कार्टन बचे हैं।', engine: 'haiku' }, 'message_id,lang')
    await p.locator('article', { hasText: m.body.slice(0, 20) }).first().getByRole('button', { name: 'Translate' }).click()
    if (await p.getByText('Your language').count()) await tap('Hindi', 0, true)
    await see(/ओट मिल्क/); await see(m.body.slice(0, 20)); await wide()
  })
  await step('chat: remove my message, it is hidden and kept', async () => {
    await p.locator('article', { hasText: 'Milk delivery' }).getByRole('button', { name: 'More for this message' }).click(); await tap('Remove for everyone'); await see('Message removed')
    if (!(await rows('staff_messages')).some(m => /Milk delivery/.test(m.body) && m.held_reason === 'removed')) throw new Error('the row was not kept')
  })
  await step('chat: a group and a photo sheet', async () => { await tap('Back', 0, true); await tap('New chat'); await tap('Make a group'); await p.getByLabel('Name of the group').fill('Weekend crew'); await p.getByRole('dialog').getByRole('group').getByRole('button').first().click(); await wide(); await tap('Make the group'); await p.getByRole('heading', { name: /Weekend crew/ }).waitFor() })
  await step('chat: start a poll and vote', async () => { await tap('Back', 0, true); await tap('Poll', 0, true); await p.getByLabel('Question').fill('Christmas lunch?'); await p.getByLabel('Answer 1').fill('Monday'); await p.getByLabel('Answer 2').fill('Tuesday'); await tap('Start the poll'); await see('Christmas lunch?'); await tap('Tuesday', 0, true); await see(/✓ Tuesday/); await wide(); await small() })
  await open()
  await go('/staff/team')
  await step('owner: posts a must-read and sees who is left', async () => { await see('Everyone'); await tap('Must-read'); await p.getByLabel('Title').fill('New closing steps'); await p.getByRole('dialog').getByLabel('Message').fill('Lock the back door last.'); await wide(); await tap('Post it'); await see(/Open Everyone to see/); await tap(/^.?\s*Everyone/); await see(/0 confirmed\./); await see(/Waiting for:/); await wide(); await small() })
}
if (part === 'bids') {
  await open()
  await go('/staff/portal')
  await step('staff: ask for an open shift with a word to the manager', async () => { await btn('I want it').first().waitFor({ timeout: 240000 }); await tap('I want it'); await p.getByLabel(/Anything to tell/).fill('Can stay to close'); await tap('Ask for it'); await see(/Asked\. Your manager picks/); await wide(); await small() })
  await step('staff: join the last-minute list', async () => { await tap('Add me'); await see(/You are on the last-minute list/) })
  const claim = (await rows('shift_swaps')).find(r => /Can stay to close/.test(r.notes ?? ''))
  console.log('     claim stored:', !!claim)
  const shift = JSON.parse(claim.notes).shift, team = (await rows('staff_members')).filter(x => x.id !== me.id)
  // Two more people ask (written straight to the pretend database: they have no login there).
  for (const [i, x] of team.slice(4, 6).entries()) await put('shift_swaps', { business_id: BIZ, requester_id: x.id, target_id: null, shift_date: shift.start.slice(0, 10), status: 'pending', notes: JSON.stringify({ v: 1, kind: 'claim', shift, peer: 'none', message: i ? null : 'Happy to close' }) })
  await put('staff_skills', { business_id: BIZ, name: 'Coffee machine' })
  await open()
  await go('/dashboard/staff')
  await step('owner: see who asked, with what each costs', async () => { await btn('See who asked').first().waitFor({ timeout: 240000 }); await btn('See who asked').first().click(); await see('Can stay to close'); await see('Happy to close'); await see(/h already this week/); await wide(); const h = await p.evaluate(() => Math.min(...[...document.querySelectorAll('[role=dialog] button')].map(b => b.getBoundingClientRect().height))); if (h < 43.5) throw new Error('a button is ' + h + 'px') })
  await step('owner: give it to one; the others are told', async () => {
    await p.getByRole('dialog').getByRole('button', { name: 'Give it to them' }).last().click(); await see(/has it\. Everyone else who asked is told/)
    const all = (await rows('shift_swaps')).filter(r => r.notes && JSON.parse(r.notes).shift?.shift_id === shift.shift_id).map(r => r.status + '/' + JSON.parse(r.notes).closed).sort()
    if (all.filter(x => x === 'declined/filled').length !== 2 || !all.includes('approved/approved')) throw new Error('claims after: ' + all.join(', '))
  })
  await step('owner: offer a shift that needs a skill and a certificate, first who fits', async () => {
    await tap('+ Open shift'); const box = p.getByRole('dialog'); await box.getByLabel('Day').fill(new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10))
    await box.getByLabel('Needs a skill').selectOption({ label: 'Coffee machine' }); await box.getByLabel('Needs a certificate').selectOption({ label: 'RSA' }); await box.getByRole('button', { name: 'First who fits gets it' }).click(); await box.getByLabel(/Only if it costs/).fill('180'); await wide()
  })
  await step('owner: it is saved with its rules', async () => {
    await tap('Offer it'); await see(/The first person who fits gets it/)
    const rules = Object.values((await rows('agent_settings', '&agent_type=eq.team_app'))[0].config.open_rules)
    if (!rules.some(r => r.skill === 'Coffee machine' && r.cert === 'rsa' && r.auto === true && r.max_cost_cents === 18000)) throw new Error('rules stored: ' + JSON.stringify(rules))
  })
  await open(undefined, false)
  await go('/dashboard/staff')
  await step('owner: with the database out of reach the dashboard says so instead of a black page', async () => { await see('Your business did not load'); await btn('Try again').waitFor() })
}
if (part === 'self') {
  await patch('staff_members', `id=eq.${me.id}`, { mobile: '0400 000 001', bank_bsb: '063-000', bank_account_number: '87654321', bank_account_name: 'Aashi', custom_fields: {}, date_of_birth: null, tax_file_number: null })
  await open()
  await go('/staff/portal/details')
  await step('staff: my details, saved', async () => { await p.getByLabel('Mobile').waitFor({ timeout: 240000 }); await wide(); await small(); await p.getByLabel('Mobile').fill('0499 999 999'); await tap('Save', 0, true); await see('Saved.') })
  await step('staff: ask for a new bank account; pay stays on the old one', async () => {
    await tap('Change it'); await p.getByLabel('Name on the account').fill('Aashi Gupta'); await p.getByLabel('BSB').fill('062000'); await p.getByLabel('Account number').fill('12345678'); await wide(); await tap('Ask to change it'); await see(/account ending 678/); await wide()
    const r = (await rows('staff_members', `&id=eq.${me.id}`))[0]; if (r.bank_account_number !== '87654321') throw new Error('the account changed before the owner confirmed')
  })
  await step('staff: the tax questions', async () => { await tap('Answer the questions'); await tap('An Australian resident'); await btn('Yes', true).nth(0).click(); await btn('No', true).nth(1).click(); await p.getByRole('checkbox').check(); await wide(); await tap('Send to my manager'); await see('Sent to your manager.') })
  await go('/staff/setup')
  await step('owner: the request, the old number to ring, and the warning', async () => { await p.getByText(/Bank, super and tax to check/).waitFor({ timeout: 240000 }); await see('0400 000 001'); await see(/phone or email was changed/); await wide(); await small() })
  await step('owner: yes needs a fresh proof it is them', async () => { await tap('Confirm…'); await tap('I have asked them. Pay this account'); await p.waitForTimeout(2500); const r = (await rows('staff_members', `&id=eq.${me.id}`))[0]; if (r.bank_account_number !== '87654321') throw new Error('confirmed without a step-up') })
  await step('owner: refuse it', async () => { await go('/staff/setup'); await p.getByText('Account', { exact: false }).first().waitFor(); await tap('This is not right'); await see(/Nothing changed, and they have been told/) })
  await step('owner: add a skill and give it to someone', async () => { await p.getByLabel('Add a skill').fill('Latte art'); await tap('Add', 0, true); await p.getByRole('button', { name: /Latte art/ }).click(); await btn(/^Ben/).last().click(); await wide(); await small() })
}
if (part === 'wallet') {
  const config = on => ({ settings: { on, share_pct: 50, tips_split: null, pay_day_anchor: '2026-12-31', pay_every_days: 7 }, requests: [], withdrawn: {} })
  const early = async on => put('agent_settings', { business_id: BIZ, agent_type: 'early_pay', enabled: false, config: config(on) }, 'business_id,agent_type')
  const stored = async () => (await rows('agent_settings', '&agent_type=eq.early_pay'))[0].config
  await patch('staff_members', `id=eq.${me.id}`, { date_of_birth: '1998-04-02', pay_rate_cents: 3200, status: 'active', end_date: null, custom_fields: {} })
  await early(false)
  await open()
  await go('/staff/portal')
  await step('home: an open shift says what it adds', async () => { await p.getByText(/Adds about \$\d+\.\d\d before tax/).first().waitFor({ timeout: 240000 }); await wide() })
  await go('/staff/portal/wallet')
  await step('wallet: early pay switched off is said plainly', async () => { await p.getByText('Earned, not yet paid').waitFor({ timeout: 240000 }); await see(/has not switched on early pay/); if (await btn('Ask for early pay').count()) throw new Error('offered while off'); await see('Pay slips and super'); await see('Leave'); await wide(); await small() })
  await early(true)
  await go('/staff/portal/wallet')
  let deed = ''
  await step('wallet: what can be asked for', async () => { await btn('Ask for early pay').waitFor({ timeout: 60000 }); await see('Next pay day'); await wide(); await small() })
  await step('wallet: too much is refused, then the agreement for the exact amount', async () => {
    await tap('Ask for early pay'); const box = p.getByLabel(/How much/); await box.fill('99999'); await tap('Read the agreement'); await see(/The most you can ask for now is/)
    await box.fill('20'); await tap('Read the agreement'); await p.locator('blockquote').waitFor(); deed = await p.locator('blockquote').innerText()
    if (!/\$20\.00/.test(deed) || !/withdraw this agreement in writing at any time/.test(deed)) throw new Error('agreement: ' + deed)
    if (await btn(/^I agree/).isEnabled()) throw new Error('could agree with no name'); await wide()
  })
  await step('wallet: sign it; the words kept are the words shown', async () => {
    await p.getByLabel(/Type your full name/).fill('Aashi Gupta'); await tap(/^I agree/); await see(/Asked for \$20\.00\. Your manager decides/); await see('Waiting for your manager')
    const r = (await stored()).requests; if (r.length !== 1 || r[0].amount_cents !== 2000 || r[0].authorisation.text !== deed || r[0].authorisation.typed_name !== 'Aashi Gupta') throw new Error('stored: ' + JSON.stringify(r)); await wide(); await small()
  })
  await step('wallet: take the agreement back; the request is cancelled', async () => { await tap('Take back my agreement'); await tap('Take it back', 0, true); await see(/Your agreement is taken back/); await see(/Cancelled\. Nothing was paid/); const d = await stored(); if (d.requests[0].status !== 'cancelled' || !(d.requests[0].withdrawn_on || d.withdrawn?.[me.id])) throw new Error(JSON.stringify(d)) })
  await step('wallet: a goal is kept on this phone', async () => { await tap('Add a goal'); await p.getByLabel('What for?').fill('New bike'); await p.getByLabel(/How much does it cost/).fill('500'); await tap('Save', 0, true); await see(/New bike, \$500\.00/); await see(/No money is set aside/); await wide() })
  await step('wallet: all my pay slips', async () => { await p.getByRole('link', { name: 'All my pay slips' }).click(); await p.getByRole('heading', { name: 'My pay slips' }).waitFor({ timeout: 120000 }) })
  await go('/staff/portal/more')
  await step('more: pay slips are listed; Manage opens for someone who may', async () => { await see('My pay slips'); await p.waitForTimeout(2500); console.log('     manage shown:', await p.getByRole('link', { name: /^Manage/ }).count()); await wide(); await small() })
}
if (part === 'rules') {
  await patch('staff_members', `id=eq.${me.id}`, { status: 'active', custom_fields: {} })
  await open()
  await go('/staff/setup')
  await step('owner: write an opening list from the starter', async () => { await btn('Add a list').waitFor({ timeout: 240000 }); await tap('Add a list'); await p.getByLabel(/Jobs, one on each line/).fill('Lights on\nCount the till'); await wide(); await tap('Everyone, every shift'); await tap('Save the list'); await see(/Everyone, every shift, 2 jobs/); await wide(); await small() })
  await step('owner: nobody is asked about their health', async () => { await p.getByLabel(/Ask your own/).fill('Are you feeling sick today?'); await tap('Ask it', 0, true); await see(/does not keep answers about anyone/) })
  await step('owner: ask about the break, and set no early starts', async () => { await p.getByLabel(/Ask your own/).fill('Did you get your break?'); await tap('Ask it', 0, true); await see('Did you get your break?'); await see(/You hear about a no/); await tap('Not early'); await p.waitForTimeout(1500); const c = (await rows('agent_settings', '&agent_type=eq.team_app'))[0].config; if (c.clock_rules.early_minutes !== 0 || c.clock_rules.ask_out.length !== 1) throw new Error(JSON.stringify(c.clock_rules)); await wide() })
  // A shift for this person that starts later today, on the venue's clock.
  const wall = ms => new Date(ms).toLocaleString('sv-SE', { timeZone: 'Australia/Melbourne' }).replace(' ', 'T'), at = Date.now() + 2 * 3600_000, start = wall(at), end = wall(at + 5 * 3600_000), monday = (() => { const d = new Date(start.slice(0, 10) + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7); return d.toISOString().slice(0, 10) })()
  const week = (await rows('pos_rosters')).find(r => String(r.week_start).slice(0, 10) === monday), others = (week?.shifts ?? []).filter(x => !(x.staff_member_id === me.id && x.start_time.slice(0, 10) === start.slice(0, 10)))
  const mine = { id: 'aaaaaaaa-0000-4000-8000-000000000001', staff_member_id: me.id, staff_name: 'Aashi Gupta', staff_color: '#2D5240', start_time: start, end_time: end, break_minutes: 30, hours: 4.5, role: 'Barista', confirmed_by_staff: true, status: 'scheduled', cost_cents: 0 }
  if (week) await patch('pos_rosters', `id=eq.${week.id}`, { shifts: [...others, mine], published: true, status: 'published' }); else await put('pos_rosters', { business_id: BIZ, week_start: monday, shifts: [mine], published: true, status: 'published' })
  await go('/staff/portal')
  await step('staff: the list is on their shift, and a tick is kept', async () => { const box = p.getByLabel('Lights on').first(); await box.waitFor({ timeout: 240000 }); await box.check(); await p.waitForTimeout(1500); const sh = (await rows('pos_rosters')).flatMap(r => r.shifts).find(x => x.id === mine.id); if (!sh.tasks?.some(t => t.title === 'Lights on' && t.done_at)) throw new Error('not kept: ' + JSON.stringify(sh.tasks)); await wide() })
  await step('staff: two hours early, the clock says so and offers a way through', async () => { await tap('Clock in'); await see(/Your shift starts at/); if ((await openSheet()).length) throw new Error('it clocked'); await wide(); await small() })
  await step('staff: goes ahead with a reason', async () => { await p.getByLabel(/Working now/).fill('Asked to come early'); await tap('I am starting work now'); await see(/Working since/); const e = (await openSheet())[0].allowances; if (!e.some(x => x.type === 'rule' && x.why === 'Asked to come early')) throw new Error(JSON.stringify(e)) })
  await step('staff: the question at clock out', async () => { await tap('Clock out'); await see('Did you get your break?'); if (await p.getByRole('dialog').getByRole('button', { name: 'Clock out' }).isEnabled()) throw new Error('could skip it'); await tap('No', 0, true); await wide(); await p.getByRole('dialog').getByRole('button', { name: 'Clock out' }).click(); await see(/Clocked out at/) })
  await go('/staff/setup')
  await step('owner: sees the reason, the answer and the list', async () => { await p.getByText(/Asked to come early/).first().waitFor({ timeout: 120000 }); await see(/Answered no to/); await see(/1 of 2 done/); await wide() })
  await go('/staff/portal/more')
  await step('staff: shifts in the calendar, and the address answers', async () => {
    await tap('Set it up'); const link = await p.getByLabel(/add this address/).inputValue(), r = await fetch(link), t = await r.text(); if (r.status !== 200 || !/BEGIN:VEVENT/.test(t) || !/text\/calendar/.test(r.headers.get('content-type'))) throw new Error(r.status + t.slice(0, 200)); await wide(); await small()
    await tap('Turn it off'); await see(/no longer works/); const after = (await fetch(link, { cache: 'no-store' })).status; if (after !== 404) throw new Error('the old address answers ' + after)
  })
  await step('staff: how to put it on the phone', async () => { await see('Put My shifts on your phone'); await wide() })
  await go('/staff/setup')
  await btn('Make this tablet the clock').waitFor({ timeout: 60000 }); await tap('Make this tablet the clock'); await p.waitForURL(/kiosk/, { timeout: 120000 })
  await p.setViewportSize({ width: 1180, height: 820 })
  await step('tablet: on its side it uses the width, and has its own app', async () => { await see('Tap your name.'); const m = await p.evaluate(async () => { const l = [...document.querySelectorAll('link[rel=manifest]')].map(x => x.getAttribute('href')); return { l, m: await (await fetch(l[0])).json(), w: document.querySelector('main').getBoundingClientRect().width } }); if (m.l.length !== 1 || m.m.start_url !== '/staff/kiosk' || m.m.orientation !== 'any' || m.w < 900) throw new Error(JSON.stringify(m)); await wide() })
}
if (part === 'papers') {
  await patch('staff_members', `id=eq.${me.id}`, { status: 'active', custom_fields: {}, pay_rate_cents: 3200 })
  const saved = async () => (await rows('agent_settings', '&agent_type=eq.team_papers'))[0]?.config, dialog = () => p.getByRole('dialog')
  await open()
  await go('/dashboard/staff/handbook')
  await step('owner: write a handbook page', async () => { await btn('Write a page').waitFor({ timeout: 240000 }); await tap('Write a page'); await p.getByLabel('Page name').fill('Phones on the floor'); await p.getByLabel('What it says').fill('Keep your phone in your bag while you serve.'); await see(/not a signature/); await tap('Save page'); await see(/0 of \d+ have read it/); await see(/no staff login yet/); await wide() })
  await go('/staff/papers')
  await btn('Write what they see').waitFor({ timeout: 240000 })
  await step('owner: write the welcome; a bad link is refused', async () => { await tap('Write what they see'); await p.getByLabel(/A few words/).fill('So glad you are here.'); await p.getByLabel(/welcome video/).fill('notalink'); await tap('Save', 0, true); await see(/link does not look right/); await p.getByLabel(/welcome video/).fill('https://youtu.be/abc'); await wide(); await tap('Save', 0, true); await dialog().waitFor({ state: 'detached' }) })
  await step('owner: start someone with a buddy, and open the recipes', async () => { await p.getByLabel('Who is new?').selectOption({ index: 1 }); await p.getByLabel('Their buddy').selectOption({ index: 2 }); await wide(); await tap('Start their welcome'); await see(/They see it in their app/); await p.getByRole('switch', { name: /Show recipes/ }).click(); await see(/Staff can now see your recipes/); await wide(); await small() })
  // The made-up login is the owner and a staff member at once, and the owner is never on their own reading list: give them a start directly.
  const doc = await saved(); await patch('agent_settings', `business_id=eq.${BIZ}&agent_type=eq.team_papers`, { config: { ...doc, starts: { ...doc.starts, [me.id]: Object.values(doc.starts)[0] } } })
  await go('/staff/portal')
  await step('staff: home shows the welcome, the buddy and what to read', async () => { await p.getByText('Welcome to the team').waitFor({ timeout: 240000 }); await see(/is looking after you/); await see(/One handbook page to read/); await p.getByLabel(/first aid kit/).check(); await p.waitForTimeout(1200); if (Object.keys((await saved()).starts[me.id].done).length !== 1) throw new Error('tick not kept'); await wide(); await small() })
  await go('/staff/portal/handbook')
  await step('staff: reads it and says so', async () => { await p.getByRole('button', { name: /Phones on the floor/ }).click({ timeout: 120000 }); await see('Keep your phone in your bag while you serve.'); await see(/not a signature/); await wide(); await small(); await tap('I have read this'); await see(/You read this/) })
  await go('/dashboard/staff/handbook')
  await step('owner: changes it; the old words are kept and the person is asked again', async () => {
    await btn('Change', true).first().waitFor({ timeout: 120000 }); await tap('Change', 0, true); await p.getByLabel('What it says').fill('Keep your phone in your locker while you serve.'); await tap('Save page'); await p.getByText('Earlier words').click(); await see('Keep your phone in your bag while you serve.'); await wide()
    // Asked again by default whether or not anyone has read it yet.
    const h = (await rows('agent_settings', '&agent_type=eq.team_handbook'))[0].config; if (h.pages[0].past.length !== 1 || !h.read[h.pages[0].id][me.id].hash) throw new Error(JSON.stringify(h).slice(0, 300)); console.log('     version now:', h.pages[0].v)
    await go('/staff/portal/handbook'); await see('Changed since you read it')
  })
  await go('/staff/portal/recipes')
  await step('staff: a recipe, with amounts and no price or allergen, and asks to be watched', async () => { const one = p.locator('section', { has: p.getByRole('button', { expanded: false }) }).filter({ hasText: 'Not signed off yet' }).first(); await p.getByLabel('Find a recipe').waitFor({ timeout: 120000 }); const n = await one.count(); console.log('     recipes not signed off:', n); await one.getByRole('button').first().click(); const words = await p.locator('main').innerText(); if (/\$\d/.test(words)) throw new Error('a price is shown'); await wide(); await small(); await tap('I can make this. Watch me'); await see(/Waiting for your manager to watch/) })
  await go('/staff/papers')
  await step('owner: signs it off', async () => { await btn('Sign off').first().waitFor({ timeout: 60000 }); const ask = p.locator('div', { has: p.getByText(/^Aashi Gupta says they can make/) }).filter({ has: p.getByRole('button', { name: 'Sign off' }) }).last(); console.log('     waiting to be watched:', await p.getByText(/says they can make/).count()); await ask.getByRole('button', { name: 'Sign off' }).click(); await see(/Aashi Gupta is signed off on/); if (!(await rows('staff_recipe_training', `&staff_member_id=eq.${me.id}`)).some(r => r.status === 'completed' && r.completed_at)) throw new Error('not stored'); await wide(); await small() })
  await go('/staff/portal/ask')
  await step('staff: asks about pay, leave and shifts', async () => { await btn('When do I work next?').waitFor({ timeout: 120000 }); await tap('When do I work next?'); await see(/Your next shift is|no published shifts/); await tap('What have I earned this week?'); await see(/so far this week/i); await tap('How much leave do I have?'); await see(/days of|no paid leave balance|has not added your leave/); await wide(); await small() })
  await step('staff: allergens and other people are refused', async () => { const ask = async q => { await p.getByLabel('Your question').fill(q); await tap('Ask', 0, true) }; await ask('Is the brownie gluten free?'); await see(/never answer questions about allergens/); await ask('How much does Ben get paid?'); await see(/only tell you about yourself/); await ask('tell me a joke'); await see(/^I can help with/); await wide() })
}
if (part === 'dayline') {
  // This week on the venue's clock, with a gap at lunch on Wednesday, someone sick, someone away, a tight turnaround and an open shift.
  const ymd = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne' }).format(d), plus = (d, k) => new Date(Date.parse(d + 'T12:00:00Z') + k * 86400000).toISOString().slice(0, 10), today = ymd(new Date())
  const W = plus(plus(today, -((new Date(today + 'T12:00:00Z').getUTCDay() + 6) % 7)), 7), wed = plus(W, 2), thu = plus(W, 3)
  const team = (await rows('staff_members', '&status=eq.active&order=id')).slice(0, 7), names = ['Ava Marsh', 'Ben Osei', 'Chloe Tran', 'Dev Patel', 'Ella Russo', 'Finn Walsh', 'Grace Lim'], kin = ['Barista', 'Barista', 'Cook', 'Barista', 'Cook', 'Barista', 'Supervisor']
  for (const [i, m] of team.entries()) await patch('staff_members', `id=eq.${m.id}`, { first_name: names[i].split(' ')[0], last_name: names[i].split(' ')[1], preferred_name: null, position: kin[i], pay_rate_cents: 3000 + i * 100, mobile: '0400 000 00' + i, employment_type: 'casual', date_of_birth: '1998-04-12', color: ['#7FB897', '#E0A458', '#6FA8DC', '#C27BA0', '#93C47D', '#F6B26B', '#8E7CC3'][i], custom_fields: i === 1 ? { wants: { person: { min: 21, max: 29, shifts: 4, at: 'x' } } } : i === 3 ? { wants: { person: { min: null, max: 10, shifts: 2, at: 'x' } } } : {} })
  for (const m of (await rows('staff_members', '&status=eq.active&order=id')).slice(7)) await patch('staff_members', `id=eq.${m.id}`, { status: 'terminated' })
  let k = 0; const sh = (i, day, a, z, brk = 0, at = null) => ({ id: `dl-${++k}`, staff_member_id: team[i].id, staff_name: names[i], staff_color: '#7FB897', outlet_id: null, area_id: null, area_name: null, role: kin[i], start_time: `${day}T${a}:00`, end_time: `${day}T${z}:00`, break_minutes: brk, break_at: at, hours: 0, cost_cents: 0, notes: null, ai_generated: false, confirmed_by_staff: false, status: 'scheduled' })
  const list = [sh(0, wed, '07:00', '12:00'), sh(2, wed, '07:00', '14:00', 30, '10:30'), sh(6, wed, '15:00', '20:00'), sh(6, thu, '05:00', '11:00', 30), sh(0, thu, '07:00', '15:00', 30, '11:00'), sh(1, thu, '10:00', '16:00', 30), sh(2, plus(W, 1), '07:00', '16:00', 30, '12:00'), sh(0, W, '07:00', '16:00', 30, '12:00'), sh(1, W, '07:00', '12:00')]
  const base = (await rows('pos_rosters'))[0]
  for (const r of await rows('pos_rosters')) await patch('pos_rosters', `id=eq.${r.id}`, { week_start: plus(W, -70 - k++) , shifts: [] })
  await patch('pos_rosters', `id=eq.${base.id}`, { week_start: W, shifts: list, published: false, status: 'draft' })
  const lv = await rows('staff_leave'); await patch('staff_leave', `id=eq.${lv[0].id}`, { staff_id: team[4].id, leave_type: 'sick', status: 'approved', start_date: wed, end_date: wed }); await patch('staff_leave', `id=eq.${lv[1].id}`, { staff_id: team[5].id, leave_type: 'compassionate', status: 'approved', start_date: wed, end_date: thu })
  for (const a of await rows('staff_availability')) await patch('staff_availability', `id=eq.${a.id}`, { staff_member_id: team[3].id, day_of_week: 3, specific_date: null, unavailable_from: '15:00:00', unavailable_until: '23:59:00', is_recurring: true })
  for (const o of await rows('staff_shifts')) await patch('staff_shifts', `id=eq.${o.id}`, { status: 'filled' })
  await put('staff_shifts', { business_id: BIZ, staff_name: 'Open', staff_member_id: null, status: 'open', start_time: new Date(Date.parse(wed + 'T10:00:00+11:00')).toISOString(), end_time: new Date(Date.parse(wed + 'T14:00:00+11:00')).toISOString(), break_minutes: 0, role: 'Barista' })
  const stored = async () => (await rows('pos_rosters', `&id=eq.${base.id}`))[0], dialog = () => p.getByRole('dialog'), line = () => p.getByRole('region', { name: 'Day line' })
  const tiny = async () => { const t = await line().evaluate(e => [...e.querySelectorAll('*')].filter(x => x.childNodes.length && [...x.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(x).fontSize) < 14).map(x => x.textContent.slice(0, 20))); if (t.length) throw new Error('text under 14px: ' + t.slice(0, 4).join(' | ')) }
  const thumbs = async (what = 'button, a[href]') => { const t = await line().evaluate((e, w) => [...e.querySelectorAll(w)].filter(x => x.getBoundingClientRect().height < 43.5).map(x => `${(x.getAttribute('aria-label') || x.innerText).slice(0, 24)} ${Math.round(x.getBoundingClientRect().height)}px`), what); if (t.length) throw new Error('under 44px: ' + t.slice(0, 4).join(' | ')) }
  const clean = async () => { const t = await line().innerText(); if (/compassionate|sick leave|0400|undefined|NaN|null/i.test(t)) throw new Error('something that must not be there: ' + t.match(/.{0,20}(compassionate|sick leave|0400|undefined|NaN|null).{0,20}/i)[0]) }
  const toLine = async () => { await go('/dashboard/staff/roster?week=' + W); await line().or(btn('Day line', true)).first().waitFor({ timeout: 240000 }) }

  await open()
  await toLine()
  await step('phone: opens on Day line, one day, and names the short days', async () => { await line().getByText(/Short on/).waitFor({ timeout: 120000 }); await line().scrollIntoViewIfNeeded(); await wide(); await tiny(); await thumbs(); await clean() })
  await step('phone: Wednesday, who is on, away in words, the open shift first', async () => { await p.getByRole('tab', { name: /^Wed/ }).click(); await line().getByText('Away sick').waitFor(); await line().getByText('On leave').waitFor(); await line().getByText(/1 open shift: 10 am to 2 pm/).waitFor(); await line().getByText(/of 21 to 29 h/).waitFor(); await wide(); await tiny(); await thumbs(); await clean(); await p.getByRole('tab', { name: /^Wed/ }).evaluate(e => e.scrollIntoView({ block: 'start' })) })
  await step('phone: the strip says how short, in words', async () => { const s = line().getByRole('button', { name: /^\d short, / }).first(); await s.scrollIntoViewIfNeeded(); console.log('     short:', await line().getByRole('button', { name: /^\d short, / }).allInnerTexts()) })
  await step('phone: swiping goes to Thursday and back', async () => { const swipe = dx => line().getByRole('heading', { level: 2 }).evaluate((e, dx) => { const t = x => [new Touch({ identifier: 1, target: e, clientX: x, clientY: 300 })]; e.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: t(200), changedTouches: t(200) })); e.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: t(200 + dx) })) }, dx); await swipe(-120); await line().getByRole('heading', { name: /^Thursday/ }).waitFor(); await swipe(120); await line().getByRole('heading', { name: /^Wednesday/ }).waitFor() })
  await step('phone: tap the short stretch, see who is free and what it costs', async () => { await line().getByRole('button', { name: /^\d short, / }).last().click(); await dialog().getByRole('button', { name: /^Put on/ }).first().waitFor({ timeout: 90000 }); await dialog().getByText(/Not free/).waitFor(); const t = await dialog().innerText(); if (/sick|0400/i.test(t)) throw new Error('health or phone in the list'); console.log('     ', t.replace(/\s+/g, ' ').slice(0, 420)); await wide() })
  await step('phone: one tap makes a draft shift, not saved', async () => { const before = (await stored()).shifts.length; await dialog().getByRole('button', { name: /^Put on/ }).first().click(); await see(/on your draft/); await dialog().waitFor({ state: 'detached' }); if ((await stored()).shifts.length !== before) throw new Error('it was saved without being asked') })
  await step('phone: tap a bar, later and longer, the cost change and the hours show', async () => { await line().getByRole('button', { name: /^Ava Marsh, 7 am to/ }).click(); await dialog().getByRole('button', { name: '15 min later' }).click(); for (let i = 0; i < 4; i++) await dialog().getByRole('button', { name: '15 min longer' }).click(); await dialog().getByText('7:15 am to 1:15 pm').waitFor(); await dialog().getByText(/\$\d+\.\d\d more/).waitFor(); await wide() })
  await step('phone: keep it, and the bar has moved', async () => { await dialog().getByRole('button', { name: /^Keep it/ }).click(); await line().getByRole('button', { name: /^Ava Marsh, 7:15 am to 1:15 pm/ }).waitFor() })
  await step('phone: give a shift to someone else', async () => { await line().getByRole('button', { name: /^Chloe Tran, 7 am to/ }).click(); await dialog().getByRole('button', { name: 'Give it to someone' }).click(); await dialog().getByRole('button', { name: /^Give / }).first().waitFor({ timeout: 60000 }) })
  await step('phone: given', async () => { const g = dialog().getByRole('button', { name: /^Give / }).first(), to = (await g.getAttribute('aria-label')).slice(5); await g.click(); await line().getByRole('button', { name: new RegExp(`^${to}, 7 am to 2 pm`) }).waitFor(); console.log('     to', to) })
  await step('phone: a person with something to fix says what, and offers the fix', async () => { await p.getByRole('tab', { name: /^Thu/ }).click(); await line().getByText(/to fix/).first().waitFor({ timeout: 60000 }); await line().getByRole('button', { name: /^Grace Lim, .*to fix/ }).first().click(); await dialog().getByRole('button', { name: /^Start at/ }).first().waitFor(); await dialog().getByRole('link', { name: 'Call Grace' }).waitFor(); await wide() })
  await step('phone: the fix is one tap', async () => { await dialog().getByRole('button', { name: /^Start at/ }).first().click(); await see(/Not saved yet/); await btn('Close').first().click(); await line().getByText(/Grace Lim/).first().waitFor() })
  await step('phone: set the hours someone wants', async () => { await line().getByRole('button', { name: /^Grace Lim, / }).first().click(); await dialog().getByRole('button', { name: 'Set hours wanted' }).click(); await dialog().getByLabel(/At least/).fill('20'); await dialog().getByLabel(/At most/).fill('25'); await dialog().getByLabel('Shifts').fill('4'); await dialog().getByRole('button', { name: 'Save hours wanted' }).click(); await dialog().getByText('Hours wanted: 20 to 25 h, about 4 shifts').waitFor({ timeout: 60000 }) })
  await step('phone: saved only when Save draft is pressed', async () => { await btn('Close').first().click(); await btn(/Save draft/i).first().click(); await see(/Roster saved as draft/); const s = (await stored()).shifts; if (s.length !== list.length + 1) throw new Error(`expected ${list.length + 1} shifts, found ${s.length}`) })
  await go('/staff/portal/availability')
  await step('staff phone: says the hours they would like', async () => { await p.getByRole('heading', { name: 'Hours I would like' }).waitFor({ timeout: 240000 }); await p.getByLabel(/At least/).fill('15'); await p.getByLabel(/At most/).fill('10'); await tap('Save my hours'); await see(/more than the least/); await p.getByLabel(/At most/).fill('24'); await tap('Save my hours'); await see(/Your manager can see it/); await wide() })

  await open({ width: 820, height: 1100 })
  await toLine()
  await step('tablet: the grid opens first on a wide screen, and Day line is one tap', async () => { await btn('Day line', true).click(); await line().getByText(/Short on|Every open hour/).waitFor({ timeout: 60000 }); await line().scrollIntoViewIfNeeded(); await wide(); await tiny(); await thumbs('button:not([data-shift])'); await clean() })
  const box = () => p.locator('[data-line-box]')
  const toDay = async i => { await box().evaluate((e, i) => { const l = e.querySelectorAll('[data-person]')[0].querySelectorAll('[data-day]'); e.scrollLeft = l[i].offsetLeft - 214 }, i); await p.waitForTimeout(400) }
  await step('tablet: the names stay put while the week slides', async () => { const x = async () => (await line().getByRole('button', { name: /^Ava Marsh, [\d.]+ (of|h)/ }).boundingBox()).x; const a = await x(); await toDay(2); const b = await x(); if (Math.abs(a - b) > 1) throw new Error(`names moved ${b - a}px`) })
  const bar = who => line().locator(`button[data-shift][aria-label^="${who}"]`)
  await step('tablet: hold a bar and slide it an hour later; it says the times, the cost and what is in the way', async () => { const one = line().locator('[data-day="' + wed + '"] button[data-shift]').first(); const was = await one.getAttribute('aria-label'); console.log('     was:', was); const r = await one.boundingBox(); await p.mouse.move(r.x + 30, r.y + 20); await p.mouse.down(); await p.mouse.move(r.x + 50, r.y + 20, { steps: 4 }); await p.mouse.move(r.x + 70, r.y + 20, { steps: 4 }); await p.waitForTimeout(1500); const said = await p.locator('div[role=status]').filter({ hasText: / to / }).last().innerText(); console.log('     while moving:', said.replace(/\s+/g, ' ')); await p.screenshot({ path: `${out}/dayline-moving.png` }); await p.mouse.up(); await p.waitForTimeout(1500); if (await dialog().count()) { console.log('     asked:', (await dialog().innerText()).replace(/\s+/g, ' ').slice(0, 200)); await dialog().getByRole('button', { name: 'Put it there anyway' }).click(); await p.waitForTimeout(1200) } if (await line().locator(`[aria-label="${was}"]`).count()) throw new Error('the bar did not move') })
  await step('tablet: drop it where they are away, and it asks first; put back leaves it alone', async () => { const one = line().locator('[data-day="' + wed + '"] button[data-shift]').first(), was = await one.getAttribute('aria-label'), r = await one.boundingBox(), t = await line().locator(`[data-person="${team[5].id}"] [data-day="${wed}"]`).boundingBox(); await p.mouse.move(r.x + 30, r.y + 20); await p.mouse.down(); await p.mouse.move(r.x + 34, t.y + 10, { steps: 6 }); await p.mouse.move(r.x + 30, t.y + 26, { steps: 3 }); await p.mouse.up(); await dialog().getByText('Put it there?').waitFor(); await dialog().getByText(/leave/).first().waitFor(); await p.screenshot({ path: `${out}/dayline-asks.png` }); await dialog().getByRole('button', { name: 'Put it back' }).click(); if (!await line().locator(`[aria-label="${was}"]`).count()) throw new Error('it moved anyway') })
  await step('tablet: pull the end of a bar to make it longer', async () => { const one = line().locator('[data-day="' + wed + '"] button[data-shift]').last(), was = await one.getAttribute('aria-label'); await one.evaluate(e => { const b = e.closest('[data-line-box]'); b.scrollLeft += e.getBoundingClientRect().right - b.getBoundingClientRect().right + 90 }); await p.waitForTimeout(300); const r = await one.boundingBox(); await p.mouse.move(r.x + r.width - 6, r.y + 20); await p.mouse.down(); await p.mouse.move(r.x + r.width + 36, r.y + 20, { steps: 6 }); await p.mouse.up(); await p.waitForTimeout(1500); if (await dialog().count()) await dialog().getByRole('button', { name: 'Put it there anyway' }).click(); await p.waitForTimeout(1000); if (await line().locator(`[aria-label="${was}"]`).count()) throw new Error('it did not get longer') })
  await toDay(2)
  await step('tablet: with a finger, hold for a moment then slide', async () => {
    const one = line().locator('[data-day="' + wed + '"] button[data-shift]').first(), was = await one.getAttribute('aria-label'), r = await one.boundingBox(), cdp = await c.newCDPSession(p), at = (x, y) => [{ x, y }], x = r.x + 30, y = r.y + 20
    // A quick flick scrolls and moves nothing.
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(x, y) }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(x + 40, y) }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await p.waitForTimeout(800)
    if (await dialog().count() || !await line().locator(`[aria-label="${was}"]`).count()) throw new Error('a flick moved a shift')
    await toDay(2); const q = await one.boundingBox(), X = q.x + 30
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(X, y) }); await p.waitForTimeout(450); for (const d of [10, 25, 40]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(X + d, y) }); await p.waitForTimeout(300); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await p.waitForTimeout(1500)
    if (await dialog().count()) await dialog().getByRole('button', { name: 'Put it there anyway' }).click(); await p.waitForTimeout(1000)
    if (await line().locator(`[aria-label="${was}"]`).count()) throw new Error('holding and sliding did not move it')
  })
  await step('tablet: choose what to show, grouped by job', async () => { await tap('What to show'); await dialog().getByLabel('Group people by job').check(); await dialog().getByLabel('How many shifts').check(); await btn('Close').first().click(); await line().getByText('Cook', { exact: true }).first().waitFor(); await wide() })
  await step('tablet: the grid never names a kind of leave', async () => { await btn('See the grid').click(); await see('Away sick'); const t = await p.locator('main').innerText(); if (/compassionate|sick leave/i.test(t)) throw new Error('a kind of leave is on the grid') })
  await p.emulateMedia({ colorScheme: 'light' }); await btn('Day line', true).click(); await p.evaluate(() => { document.documentElement.classList.remove('dark'); document.documentElement.setAttribute('data-theme', 'light') })
  await step('tablet: light', async () => { await line().scrollIntoViewIfNeeded(); await toDay(2); await tiny() })
}
await b?.close()
console.log(bad ? `${bad} step(s) failed` : 'all steps passed', '· screenshots in', out)
process.exit(bad ? 1 : 0)
