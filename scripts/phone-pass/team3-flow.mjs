// TEAM-3 — press the real buttons at 384px against the pretend database: leave that builds up, the calendar, manager
// permissions, the roster's award check, the timesheet rule, the award level card, the manager's page and the wall print.
//   node scripts/phone-pass/team3-flow.mjs --out <dir> [--only leave,perms,…] [--base …] [--fake …]   (fake-supabase + next dev must be running)
import { mkdirSync } from 'node:fs'
import chromiumPack from '@sparticuz/chromium'
import { chromium } from 'playwright-core'
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const out = opt('out', '/tmp/team3-flow'), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399'), only = opt('only', '').split(',').filter(Boolean)
mkdirSync(out, { recursive: true })
const hash = s => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) } return h >>> 0 }
const uuid = (t, i) => `${hash(t).toString(16).padStart(8, '0')}-0000-4000-8000-${String(i + 1).padStart(12, '0')}`
const rest = (table, q, method, body) => fetch(`${FAKE}/rest/v1/${table}${q}`, { method, headers: { 'content-type': 'application/json', apikey: 'stub', authorization: 'Bearer stub', prefer: 'return=representation' }, body: JSON.stringify(body) }).then(r => r.text())
if (!process.argv.includes('--keep')) {
  await fetch(FAKE + '/__reset', { method: 'POST', body: '{}' })
  // One full-timer and one part-timer, so leave has someone to build up for (the made-up team is all casual, like Sip).
  console.log('set up', (await rest('staff_members', `?id=eq.${uuid('staff_members', 4)}`, 'PATCH', { employment_type: 'full_time', start_date: '2026-11-02' })).slice(0, 60))
  await rest('staff_members', `?id=eq.${uuid('staff_members', 5)}`, 'PATCH', { employment_type: 'part_time' })
}
const s = await (await fetch(FAKE + '/__session')).json()
let b, p
async function open() {
  await b?.close().catch(() => {})
  b = await chromium.launch({ executablePath: await chromiumPack.executablePath(), args: chromiumPack.args.filter(a => !/disable-web-security|single-process|no-zygote/.test(a)), headless: true })
  const c = await b.newContext({ viewport: { width: 384, height: 812 }, deviceScaleFactor: 1.5, hasTouch: true, isMobile: true, timezoneId: 'Australia/Melbourne', locale: 'en-AU', reducedMotion: 'reduce', serviceWorkers: 'block', bypassCSP: true })
  await c.addInitScript(() => { try { for (const k of ['aria_tour_done', 'aria_tour_completed', 'aria-tour-seen', 'pwa-install-dismissed', 'aria_install_dismissed']) localStorage.setItem(k, '1'); for (let d = -1; d < 2; d++) localStorage.setItem('aria_briefing_dismissed_' + new Date(Date.now() + d * 86400000).toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' }), '1') } catch { /* no storage */ } })
  await c.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(s)).toString('base64url'), url: BASE }])
  await c.route('**/*', r => (/^(data|blob):/.test(r.request().url()) || r.request().url().startsWith(BASE) || r.request().url().startsWith(FAKE) ? r.continue() : r.abort()))
  p = await c.newPage(); p.setDefaultTimeout(60000)
  p.on('dialog', d => d.dismiss().catch(() => {}))
}
let n = 0, bad = 0
const shot = async name => { await p.waitForTimeout(400); await p.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}-${name}.png`, fullPage: true }) }
const wide = async () => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
const step = async (name, f) => { try { await f(); const over = await wide(); console.log(over > 2 ? 'WIDE' : 'ok  ', name, over > 2 ? `(page scrolls sideways by ${over}px)` : '') ; if (over > 2) bad++ } catch (e) { bad++; console.log('FAIL', name, '::', String(e.message).split('\n')[0]) } await shot(name.replace(/\W+/g, '-').slice(0, 40)).catch(() => {}) }
const tap = async (text, nth = 0) => { const l = p.getByRole('button', { name: text }).nth(nth); await l.scrollIntoViewIfNeeded(); await l.click() }
const see = t => p.getByText(t).first().waitFor()
const go = async path => { await open(); await p.goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 240000 }) }
const run = k => !only.length || only.includes(k)

if (run('leave')) {
  await go('/dashboard/staff/leave')
  await step('leave: a waiting request says what is in the way', async () => { await see(/is already off|also asking to be off/) })
  await step('leave: set a balance for the full-timer', async () => {
    await tap('Balances'); await see(/Type one real balance/)
    await p.getByLabel('Person').selectOption(uuid('staff_members', 4)); await p.getByLabel('Balance in days').fill('10')
    await p.getByLabel('Counts from').fill(new Date(Date.now() - 21 * 86400000).toISOString().slice(0, 10)); await tap('Save'); await see(/built up/)
  })
  await step('leave: the working, week by week', async () => { await tap('How this was worked out'); await see(/ordinary hours =/); await see(/38 h agreed/) })
  await step('leave: what unused leave would cost', async () => { await see(/Unused annual leave would cost today/); await tap('Show the working'); await see(/Leave loading is not included/) })
  await step('leave: calendar, block out dates', async () => {
    await tap('Calendar'); await see(/Dates you do not want leave taken/)
    const d = new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10)
    await p.getByLabel('First day').fill(d); await p.getByLabel('Last day').fill(d); await p.getByLabel(/Why/).fill('Stocktake'); await tap('Block these dates'); await see(/Stocktake/)
  })
  await step('leave: the request now warns about the blocked date', async () => { await tap('Requests'); await see(/Falls in a time you blocked out for leave: Stocktake/) })
}
if (run('perms')) {
  await go('/dashboard/staff/permissions')
  await step('permissions: everything starts off', async () => { await see(/What managers can do/); await see(/nothing switched on/) })
  await step('permissions: switch one on, see it recorded', async () => { await p.getByRole('button', { name: /nothing switched on/ }).first().click(); await p.getByRole('switch', { name: /Approve leave/ }).click(); await see(/You: Let .* approve leave/) })
}
if (run('roster')) {
  await go('/dashboard/staff/roster')
  await step('roster: the award check, in sentences', async () => { await p.getByRole('region', { name: 'Award and fatigue check' }).waitFor({ timeout: 120000 }); await see(/to look at before you publish|Nothing breaks the award rules/) })
  await step('roster: what it checks and what it does not', async () => { await tap('What this checks, and what it does not'); await see(/Not checked: under-18 hours/) })
  await step('roster: set a wage target', async () => { await p.getByLabel(/Wage target/).fill('30'); await tap('Save target'); await see(/30% target|wage target is 30%/) })
}
if (run('sheets')) {
  await go('/dashboard/staff/timesheets')
  await step('timesheets: the owner’s rule is there and off', async () => { const sw = p.getByRole('switch', { name: /Approve clean timesheets by themselves/ }); await sw.waitFor({ timeout: 120000 }); if (await sw.isChecked()) throw new Error('on by default') })
  await step('timesheets: switch it on and pick a tolerance', async () => { await p.getByRole('switch', { name: /Approve clean timesheets by themselves/ }).check(); await see(/Counts as on time within/); await see(/never trimmed to the roster/) })
}
if (run('person')) {
  await go('/dashboard/staff/' + uuid('staff_members', 4))
  await step('person: award level card says what is unknown', async () => { await p.getByRole('region', { name: 'Award level' }).waitFor({ timeout: 120000 }); await see(/Date of birth is not recorded|least for an ordinary hour|the lowest adult level is the minimum/) })
  await step('person: pay extras, super fund and final pay', async () => { await p.getByRole('region', { name: 'Pay extras and super' }).waitFor({ timeout: 120000 }); await tap('If they left today: final pay'); await see(/Check with your accountant/) })
}
if (run('pay')) {
  await go('/dashboard/staff/payroll')
  await step('pay: early pay is there and off', async () => { const sw = p.getByRole('switch', { name: /Offer early pay at this venue/ }); await sw.waitFor({ timeout: 120000 }); if (await sw.isChecked()) throw new Error('on by default') })
  await step('pay: switch early pay on, see the limits', async () => { await p.getByRole('switch', { name: /Offer early pay at this venue/ }).click(); await tap(/Limits: up to 50% of earned pay/); await see(/Closed this many days before pay day/) })
  await go('/dashboard/staff/payroll/' + uuid('payroll_runs', 0))
  await step('pay: pay slip check, super date and files on a run', async () => { await p.getByRole('region', { name: 'Pay slips, super and files' }).waitFor({ timeout: 120000 }); await see(/Files for other software/); await see(/Connect a lodging service|Send STP to the ATO|Sent to the lodging service/) })
  await go('/staff/payslips')
  await step('pay: a staff member’s own pay slips', async () => { await see(/My pay slips/); await see(/No pay slips yet|Net pay, to your bank|Paid /) })
}

if (run('join')) {
  const id = uuid('staff_members', 5)
  await rest('staff_members', `?id=eq.${id}`, 'PATCH', { employment_type: 'casual', pay_rate_cents: 3200, start_date: '2027-01-04', right_to_work_verified: false, bank_account_number: null, bank_account: null, bank_bsb: null, end_date: null, status: 'active' })
  await rest('businesses', '?id=not.is.null', 'PATCH', { abn: '51824753556', legal_name: 'Sip Pty Ltd' })
  await go('/dashboard/staff/onboarding')
  let link = ''
  await step('starters: pick a person and documents, make the link', async () => {
    await tap('Start someone’s paperwork'); await p.getByLabel(/^Who/).selectOption(id); await p.getByLabel('Casual employment letter').click(); await p.getByLabel(/First shift: when/).fill('Monday 7am, back door. Black shoes.')
    await tap('Make the link'); await tap('Send the link'); link = (await p.getByText(/https?:.*\/join\//).first().innerText()).match(/\/join\/\S+/)[0]
  })
  await step('starters: documents the owner can edit', async () => { await p.getByRole('tab', { name: 'Documents' }).click(); await tap('Casual employment letter'); await see(/not legal advice/) })
  await step('starters: Fair Work dates and casuals', async () => { await p.getByRole('tab', { name: 'Fair Work dates' }).click(); await see(/fewer than 15 employees/); await p.getByLabel(/fewer than 15/).selectOption('yes'); await see(/no date on file/) })
  await go(link)
  await step('join: the starter’s own page', async () => { await see(/Welcome, /) ; await see(/6 things to do|5 things to do/) })
  await step('join: details', async () => { const d = { 'Date of birth': '2004-03-02', Mobile: '0400 000 000', Email: 'sam@example.com', 'Their name': 'Jo', 'Their phone': '0400 000 001' }; for (const [k, v] of Object.entries(d)) await p.getByLabel(k, { exact: true }).fill(v); await tap('Save my details'); await see(/explain your rights/) })
  await step('join: Fair Work statements, dated', async () => { for (let i = 0; i < 2; i++) { const pop = p.waitForEvent('popup').then(x => x.close()).catch(() => {}); await p.getByRole('link', { name: /fairwork/ }).nth(i).click(); await pop; await p.getByRole('button', { name: 'I have it' }).first().click(); await p.waitForTimeout(900) } await p.getByLabel('Your full name').waitFor() })
  await step('join: read and sign with a finger', async () => {
    await p.getByLabel('Your full name').fill('Emily Smith'); const c = p.getByLabel('Draw your signature here'); await c.scrollIntoViewIfNeeded(); const r = await c.boundingBox()
    await p.mouse.move(r.x + 30, r.y + 90); await p.mouse.down(); for (let i = 1; i < 20; i++) await p.mouse.move(r.x + 30 + i * 12, r.y + 80 + 35 * Math.sin(i)); await p.mouse.up()
    await shot('join-signature'); await p.getByRole('checkbox').click(); await tap('Sign this document'); await p.getByLabel('Name on the account').waitFor()
  })
  await step('join: bank, tax, super, all done', async () => {
    await p.getByLabel('Name on the account').fill('E Smith'); await p.getByLabel(/BSB/).fill('063-000'); await p.getByLabel('Account number', { exact: true }).fill('12345678'); await p.getByLabel('Account number again').fill('12345678'); await tap('Save my account')
    await see(/Never type your tax file number here/); await shot('join-tax'); await p.getByRole('radio').first().click(); await tap('Save'); await p.getByText('I don’t know.').click(); await tap('Save my choice'); await see(/All done, /)
  })
  await go('/dashboard/staff/onboarding')
  await step('starters: what is left for the owner', async () => { await see(/They are done/); await see(/Open the signed copy/); await tap('I have checked it'); await see(/✓ Right to work/) })
}
if (run('hiring')) {
  await go('/dashboard/staff/hiring')
  await step('hiring: off to begin with, switch it on', async () => { await see(/nobody can see your jobs page/); await p.getByRole('switch', { name: /Switch hiring on/ }).click(); await see(/No applications waiting/) })
  await step('hiring: write a job; a question about age is stopped', async () => {
    await p.getByRole('tab', { name: 'Jobs' }).click(); await tap('Write a job'); await p.getByLabel('Job title').fill('Weekend barista'); await p.getByLabel(/About the job/).fill('Make coffee, serve customers, close up on Sundays.'); await p.getByLabel(/Pay from/).fill('20'); await see(/under the lowest adult rate/); await p.getByLabel(/Pay from/).fill('34')
    await p.getByLabel(/What you are looking for/).fill('Has made coffee in a busy cafe\nCan work weekends'); await p.getByLabel(/Questions to ask/).fill('How old are you?'); await tap('Save and open this job'); await see(/touches on age/); await p.getByLabel(/Questions to ask/).fill('Tell us about a busy shift'); await shot('hiring-job-form'); await tap('Save and open this job'); await see(/Your jobs page/)
  })
  const slug = (await p.getByText(/\/jobs\//).first().innerText()).match(/\/jobs\/\S+/)[0]
  await go('/print/hiring'); await step('hiring: the window poster', async () => { await see(/We’re hiring/); await p.getByAltText(/jobs page/).waitFor() })
  await go(slug)
  await step('jobs: the public page', async () => { await see(/Work with us/); await see(/What we are looking for/) })
  let mine = ''
  await step('jobs: apply', async () => {
    await tap('Apply for this job'); await p.getByLabel('Your name').fill('Priya Nair'); await p.getByLabel('Phone').fill('0400 000 000'); await p.getByLabel('Email').fill('priya@example.com'); await p.getByLabel(/Tell us about the work/).fill('Two years making coffee at a busy cafe.'); await tap('Sat morning'); await tap('Sun afternoon'); await p.getByRole('radio', { name: 'Yes' }).first().check(); await shot('jobs-apply-form')
    await tap('Send my application'); await see(/Your application is in/); mine = (await p.getByRole('link', { name: 'Open my application' }).getAttribute('href')).match(/\/jobs\/my\/\S+/)[0]
  })
  await go('/dashboard/staff/hiring')
  await step('hiring: read it, offer interview times', async () => { await p.getByRole('button', { name: /Priya Nair/ }).click(); await see(/Can work: Sat morning, Sun afternoon/); await tap('Interview'); await p.getByLabel('Time 1').fill('2027-03-02T10:00'); await p.getByLabel(/Where, and who/).fill('In store, ask for Jo'); await tap('Offer these times'); await see(/Text it from my phone/) })
  await go(mine)
  await step('applicant: pick a time', async () => { await see(/Pick a time below/); await p.getByRole('radio').first().check(); await tap('Book this time'); await see(/interview is booked/) })
  await go('/dashboard/staff/hiring')
  await step('hiring: make an offer', async () => { await p.getByRole('button', { name: /Priya Nair/ }).click(); await tap('Offer the job'); await p.getByLabel('First day').fill('2027-03-08'); await tap('Make this offer'); await see(/no answer yet/) })
  await go(mine)
  await step('applicant: say yes', async () => { await tap('Yes, I want the job'); await see(/You said yes/) })
  await go('/dashboard/staff/hiring')
  await step('hiring: onto the team', async () => { await p.getByRole('button', { name: /Priya Nair/ }).click(); await tap('Add to my team'); await see(/Closed \(1\)/) })
}
if (run('people')) {
  await rest('staff_members', `?user_id=eq.${s.user.id}`, 'PATCH', { user_id: null })   // one login, one person
  await rest('staff_members', `?id=eq.${uuid('staff_members', 5)}`, 'PATCH', { status: 'active', end_date: null, first_name: 'Emily', last_name: 'Smith', start_date: '2026-07-01', user_id: s.user.id, portal_enabled: true })
  await go('/dashboard/staff/people')
  await step('people: a private note, health details refused', async () => { await p.getByRole('tab', { name: 'Private files' }).or(btn('Private files')).first().click(); await p.getByRole('button', { name: /Emily Smith/ }).first().click(); await tap('Private note'); await p.getByLabel(/Only you can read this/).fill('Off with an injury'); await tap('Keep this note'); await see(/does not keep health details/); await p.getByLabel(/Only you can read this/).fill('Covered two shifts at short notice'); await tap('Keep this note'); await see(/Your private notes/) })
  await step('people: a check-in, shared', async () => { await p.getByRole('button', { name: 'Check-in', exact: true }).click(); await p.getByLabel('What is going well').fill('Great with regulars'); await p.getByLabel('What to work on').fill('Closing the till'); await p.getByLabel(/Share it with/).check(); await shot('people-checkin-form'); await tap('Save'); await see(/Shared with Emily/) })
  await step('people: a goal and a probation date', async () => { await tap('Goal'); await p.getByLabel(/What they are aiming for/).fill('Learn latte art'); await p.getByLabel(/Share it with/).check(); await tap('Save goal'); await see(/shared with them/); await tap('Probation'); await p.getByLabel('Probation ends').fill(new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10)); await tap('Save'); await see(/Probation ends. Decide/) })
  await step('people: coming up', async () => { await p.getByRole('tab', { name: 'Coming up' }).click(); await see(/Probation ends. Decide/) })
  await step('people: who reports to whom', async () => { await p.getByRole('tab', { name: 'Who reports to whom' }).click(); await see(/gives nobody permission/); await p.getByLabel('Reports to').nth(1).selectOption({ index: 1 }); await p.waitForTimeout(800) })
  await go('/staff/portal/checkins')
  await step('staff app: my check-ins, and my side of it', async () => { await see(/Great with regulars/); if (await p.getByText(/Covered two shifts/).count()) throw new Error('a private note is showing'); await p.getByLabel(/Add your side/).fill('Happy to do more closes'); await tap('Send'); await see(/Your words/) })
  await go('/dashboard/staff/people')
  await step('people: leaving, how and who', async () => { await p.getByRole('button', { name: /Emily Smith/ }).click(); await see(/Emily says:/); await tap('They are leaving'); await p.getByLabel('Last day').fill(new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' })); await p.getByLabel(/How it ended/).selectOption('They resigned'); await p.getByLabel(/Who ended it/).fill('Emily Smith'); await tap('Start their leaving list'); await see(/Keys and access cards back/); await tap('They have left'); await see(/no longer open their pay slips/); await tap('Yes, they have left'); await see(/People who left/) })
}
if (run('reports')) {
  await go('/dashboard/staff/reports')
  await step('reports: the ready ones', async () => { await see(/Attendance and lateness/); await see(/Build a report/) })
  for (const name of ['Attendance and lateness', 'Wages against sales by hour', 'Certificates running out', 'Who joined, who left', 'Leave owed']) await step('report: ' + name, async () => { await p.getByRole('button', { name: new RegExp(name) }).click(); await p.getByRole('region', { name: 'Report', exact: true }).waitFor(); await shot('report-' + name.slice(0, 12)); await tap('All reports') })
  await step('reports: build one, see it, save it', async () => { await tap('Build a report'); await p.getByLabel('Add up by').selectOption('person'); await p.getByLabel('Name', { exact: true }).fill('Hours by person'); await tap('See it'); await p.getByRole('region', { name: 'Report', exact: true }).waitFor(); await shot('report-builder'); await tap('Save this report'); await p.getByRole('button', { name: 'Email it to me' }).waitFor() })
  await step('reports: email it to myself, then stop', async () => { await tap('Email it to me'); await see(/Only to you/); await tap('Start emailing it'); await p.getByRole('button', { name: /Emailed weekly/ }).click(); await tap('Stop emailing it'); await p.getByRole('button', { name: 'Email it to me' }).waitFor() })
}
if (run('sites')) {
  await go('/dashboard/staff/sites')
  await step('sites: the week, each site against its budget', async () => { await see(/Weekly wage budget/); await p.getByLabel(/Weekly wage budget/).first().fill('900'); await tap('Save'); await see(/its budget of \$900/) })
  await step('sites: who works where', async () => { await p.getByRole('tab', { name: 'Who works where' }).click(); await p.getByLabel('Usually works at').nth(1).selectOption({ index: 2 }); await p.waitForTimeout(900) })
  await go('/dashboard/staff/roster')
  await step('roster: pick a site', async () => { const pick = p.getByLabel('Site', { exact: false }).first(); await pick.waitFor({ timeout: 120000 }); await see(/weekly budget of \$900/); await shot('roster-site-one'); await pick.selectOption({ index: 1 }); await p.waitForTimeout(2500) })
  await go('/staff/portal')
  await step('staff app: the shift says which site', async () => { await see(/Main/) })
}
if (run('rules')) {
  await go('/dashboard/staff/rules')
  await step('rules: people needed', async () => { await see(/The least you want on/); await p.getByLabel(/At least this many/).fill('3'); await tap('Add rule'); await see(/Mon, Tue, Wed, Thu, Fri, 7 am to 3 pm/); await shot('rules-cover') })
  await step('rules: what the auto-built week puts first', async () => { await p.getByRole('tab', { name: 'Auto-built week' }).click(); await p.getByRole('radio', { name: /Lowest wage cost/ }).click(); await p.getByRole('radio', { name: /Lowest wage cost/, checked: true }).waitFor() })
  await step('rules: stops, swaps and late alerts are off until pressed', async () => { await p.getByRole('tab', { name: /Stops/ }).click(); if (await p.getByRole('switch', { checked: true }).count()) throw new Error('one was on'); await p.getByRole('switch', { name: /agreed swaps/ }).click(); await see(/Most it may add to wages/); await shot('rules-stops') })
  await step('rules: an area', async () => { await p.getByRole('tab', { name: 'Areas' }).click(); await p.getByLabel('New area').fill('Window bar'); await tap('Add area'); await see(/Window bar/) })
  await go('/dashboard/staff/roster')
  await step('roster: falls short of the cover rule, and read by area', async () => { await see(/you asked for 3/); await tap('See it by area'); await see(/No area picked/); await shot('roster-by-area') })
  await go('/dashboard/staff/away')
  await step('away: their shifts and who is free', async () => { const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10); await p.getByLabel(/^Who/).first().selectOption({ index: 2 }); await p.getByLabel('First day').fill(day(0)); await p.getByLabel('Last day').fill(day(9)); await tap('Show their shifts'); await p.getByText(/Who takes it|no coming shifts|Nobody else is free/).first().waitFor(); await shot('away') })
  await step('away: put someone on', async () => { const b = p.getByRole('button', { name: 'Put them on' }); if (!(await b.count())) throw new Error('nobody to put on'); await p.getByLabel(/^Who takes it/).first().selectOption({ index: 1 }); await b.first().click(); await see(/ is on /) })
  await go('/dashboard/staff')
  await step('staff: today so far', async () => { await see(/Wages this week/); await shot('needs-you') })
}
if (run('rows2')) {
  await go('/dashboard/staff/roster')
  await step('roster: plan break times', async () => { await tap('Plan break times'); await see(/a time now|already has a time|No shift this week/); await shot('roster-breaks') })
  await step('roster: type a change; with no model reachable it says so and changes nothing', async () => { await p.getByText('Type a change').click(); await p.getByLabel(/What should change/).fill('Extend Friday closers to 10'); await tap('Show me'); await see(/could not read that just now/); await shot('roster-typed') })
  await go('/dashboard/staff/handbook')
  await step('handbook: write a page', async () => { await tap('Write a page'); await p.getByLabel('Page name').fill('Opening the shop'); await p.getByLabel('What it says').fill('Lights first. Then the till. Then the coffee machine.'); await tap('Save page'); await see(/Still to read/); await shot('handbook-page') })
  await step('handbook: ask for a paper', async () => { await p.getByRole('tab', { name: 'Ask for a paper' }).click(); await p.getByLabel('What you need').selectOption('first_aid'); for (const c of await p.getByRole('checkbox').all()) await c.check(); await tap('Ask'); await see(/not added yet/) })
  await go('/staff/portal/handbook')
  await step('staff app: read it, and see what is needed', async () => { await see(/Your manager needs/); await p.getByRole('button', { name: /Opening the shop/ }).click(); await shot('staff-handbook'); await tap('I have read this'); await see(/You read this/) })
  await go('/dashboard/staff/people')
  await step('people: eight weeks, then pause and back', async () => { await p.getByRole('button', { name: /last check-in|no check-in/ }).first().click(); await see(/Last 8 weeks/); await tap('Pause'); await shot('people-pause'); await p.getByRole('button', { name: 'Pause' }).last().click(); await see(/Paused: not rostered/); await tap('They are back'); await p.getByText(/Paused: not rostered/).first().waitFor({ state: 'detached' }) })
  await go('/dashboard/staff/import')
  await step('import: look first, then add', async () => { await p.getByLabel(/Or paste it here/).fill('First name,Last name,Mobile,Job,Type,Hourly rate,TFN\nPriya,Shah,0411 222 333,Barista,Casual,32.50,1\nBo,,,Cook,Casual,30,'); await tap('Look first'); await see(/Left out on purpose: TFN/); await see(/Needs a first and a last name/); await shot('import-look'); await tap('Add 1 person'); await see(/1 person is on your team now/) })
  await go('/dashboard/staff/' + uuid('staff_members', 4))
  await step('profile: a pay rise from a date', async () => { await tap(/^Pay/i); await p.getByLabel(/New rate, \$ an hour/).fill('36.50'); await p.getByLabel('Starts on').fill(new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10)); await tap('Set the new rate'); await see(/36\.50\/hr/); await shot('profile-rate') })
  await go('/dashboard/staff/training')
  await step('training: the notes tab is there', async () => { await tap(/Let Aria set you up/); await tap('From my notes'); await see(/using only what you wrote/); await shot('training-notes') })
}
if (run('manage')) {
  await go('/staff/manage')
  await step('manage: the manager page shows what is switched on', async () => { await see(/Manage/); await p.getByText(/Nobody is waiting on an answer|Decline/).first().waitFor({ timeout: 120000 }) })
}
if (run('print')) {
  const mon = new Date(); mon.setUTCDate(mon.getUTCDate() - ((mon.getUTCDay() + 6) % 7))
  await go('/print/roster/' + mon.toISOString().slice(0, 10))
  await step('print: the roster for the wall', async () => { await see(/Roster: week of/); await see(/your phone is right/) })
}
const log = (await (await fetch(FAKE + '/__log')).json()).filter(l => l.write)
console.log('writes', log.map(l => `${l.write} ${l.table} ${l.n}`).join(', '))
await b?.close(); console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0)
