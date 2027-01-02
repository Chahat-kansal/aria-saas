// MS-GUEST — initials, this week's challenge, bring a friend, shops nearby, thanks and years in the staff app, a staff post draft, and a look back on a hire.
//   bash scripts/phone-pass/start.sh &   then   node scripts/phone-pass/guest-flow.mjs --out <dir> [--only guest,staff,owner]
import { createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { browser, database } from '../team-bars/lib.mjs'
const sharp = createRequire(import.meta.url)('sharp'), opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }
const out = opt('out', '/tmp/guest-flow'), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399'), only = opt('only', 'guest,staff,owner'), MANAGER = '99999999-9999-4999-8999-999999999999'
mkdirSync(out, { recursive: true }); const db = database(FAKE); await db.reset()
const staff = (await db.rows('staff_members')).find(s => s.portal_enabled), others = (await db.rows('staff_members')).filter(s => s.id !== staff.id && s.status === 'active'), biz = (await db.rows('businesses'))[0], items = (await db.rows('pos_products')).filter(p => p.is_active)
const u = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, ymd = (n = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Melbourne' }).format(new Date(Date.now() - n * 864e5)), iso = d => new Date(Date.now() + d * 864e5).toISOString(), yearsAgo = (y, d) => `${Number(ymd(d).slice(0, 4)) - y}${ymd(d).slice(4)}`
await db.patch('businesses', `id=eq.${biz.id}`, { user_id: MANAGER, logo_url: null, postcode: '3000', lat: null, lng: null, is_active: true })
let bad = 0, n = 0
const is = (what, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what}: ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`) }
const look = async (p, name) => {
  await p.waitForTimeout(600); await p.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}-${name}.png`, fullPage: true })
  const wrong = await p.evaluate(() => { const t = document.body.innerText, w = document.documentElement.scrollWidth - innerWidth, r = []; if (w > 1) r.push(w + 'px too wide'); const odd = t.match(/\bundefined\b|\bNaN\b|\[object Object\]|Invalid Date|\bnull\b/g); if (odd) r.push('raw words ' + odd); return r })
  if (wrong.length) { bad++; console.log('LOOK', name, wrong.join(' | ')) }
}
const step = async (p, name, f) => { try { await f(); console.log('ok  ', name) } catch (e) { bad++; console.log('FAIL', name, '::', String(e.message).split('\n').slice(0, 5).join(' ')) } await look(p, name.replace(/\W+/g, '-').slice(0, 44)).catch(() => {}) }
const open = async who => { const s = await (await fetch(FAKE + '/__session' + (who === 'boss' ? '?as=manager' : ''))).json(), w = await browser(BASE, FAKE, 'phone', s); w.p.on('pageerror', x => console.log('     page error:', x.message.slice(0, 200))); w.p.on('dialog', d => d.accept()); await w.p.addInitScript(() => addEventListener('DOMContentLoaded', () => { const x = document.createElement('style'); x.textContent = 'nextjs-portal{display:none}'; document.head.append(x) })); w.p.setDefaultTimeout(30000); return w }
const arrive = async (w, path, what) => { for (let i = 0; ; i++) { await w.go(path); try { await (typeof what === 'string' && what.startsWith('[') ? w.p.locator(what) : w.p.getByText(what)).first().waitFor({ timeout: 90000 }); return } catch (e) { if (i === 2) throw e } } }

if (only.includes('guest')) {
  const cx = (await db.rows('cx_sessions', '&limit=1'))[0], me = (await db.rows('pos_customers', '&limit=1'))[0], ident = { id: cx.loyalty_identity_id }
  await db.patch('cx_sessions', 'id=eq.' + cx.id, { token_hash: createHash('sha256').update('visitor').digest('hex'), business_id: biz.id, loyalty_identity_id: ident.id, revoked_at: null, expires_at: '2099-01-01T00:00:00Z' })
  await db.patch('pos_customers', 'id=neq.' + me.id, { loyalty_identity_id: null })
  await db.patch('pos_customers', 'id=eq.' + me.id, { business_id: biz.id, loyalty_identity_id: ident.id, deleted_at: null, name: 'Mia Chen', referral_code: 'MIA7K2P' })
  const cfg = (await db.rows('pos_loyalty_config', '&business_id=eq.' + biz.id))[0], set = { program_enabled: true, public_enrol_enabled: true, challenges_enabled: true, challenge_reward_points: 50, referrals_enabled: true, referral_bonus_points: 100, referee_bonus_points: 50 }
  await db.del('pos_loyalty_config', 'business_id=not.is.null'); await db.put('pos_loyalty_config', { ...(cfg ?? {}), business_id: biz.id, ...set })
  await db.del('loyalty_challenges', 'id=not.is.null'); await db.put('loyalty_challenges', { id: u(1), business_id: biz.id, customer_id: me.id, title: 'Visit twice this week', description: 'x', target_metric: 'visit_count', target_count: 2, progress: 1, reward_points: 50, status: 'active', starts_at: iso(-2), expires_at: iso(5), created_at: iso(-2) })
  await db.put('businesses', { ...biz, booking_table_mode: 'auto', id: u(50), user_id: MANAGER, name: 'Bread, Butter & Co', slug: 'bread-butter', suburb: 'Carlton', postcode: '3000', logo_url: null, lat: null, lng: null, booking_link_slug: null }); await db.put('businesses', { ...biz, booking_table_mode: 'auto', id: u(51), user_id: MANAGER, name: 'Not Listed', slug: 'not-listed', postcode: '3000', logo_url: null, booking_link_slug: null })
  await db.del('agent_settings', 'agent_type=eq.cx_app'); for (const [id, on] of [[biz.id, true], [u(50), true], [u(51), false]]) await db.put('agent_settings', { business_id: id, agent_type: 'cx_app', enabled: false, config: { nearby: { on } }, updated_at: iso(0) })
  const w = await open('boss'), p = w.p; await w.c.addCookies([{ name: 'cx_session', value: 'visitor', url: BASE }])
  await step(p, 'app home: initials and the challenge', async () => { await arrive(w, '/' + biz.slug, '[data-week-challenge]'); await p.locator('[data-shop-mark]').first().waitFor() })
  await step(p, 'rewards: challenge and bring a friend', async () => { await arrive(w, '/' + biz.slug + '/rewards', '[data-bring-friend]'); await p.getByText('1 of 2 done', { exact: false }).or(p.getByText('of 2 done')).first().waitFor(); await p.getByText('You get 100 points and they get 50').waitFor(); await p.evaluate(() => { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }) }); await p.getByRole('button', { name: 'Share my link' }).click(); await p.getByText(/Link copied|Your link:/).waitFor() })
  await step(p, 'wallet: shops nearby', async () => { await arrive(w, '/' + biz.slug + '/wallet', '[data-nearby]'); is('only the listed one', await p.locator('[data-nearby] a').count(), 1) })
  for (const [path, name] of [['/menu', 'menu'], ['/scan', 'code'], ['/account', 'account']]) await step(p, 'initials on ' + name, async () => { await arrive(w, '/' + biz.slug + path, '[data-shop-mark]') })
  await step(p, 'initials on the loyalty page', async () => { await arrive(w, '/loyalty/' + biz.id, '[data-shop-mark]') })
  await w.c.clearCookies({ name: 'cx_session' }); await step(p, 'initials on joining', async () => { await arrive(w, '/' + biz.slug + '/onboarding', 'Join to earn rewards'); await p.locator('[data-shop-mark]').first().waitFor() }); await w.c.addCookies([{ name: 'cx_session', value: 'visitor', url: BASE }])
  await db.patch('pos_loyalty_config', 'business_id=eq.' + biz.id, { challenges_enabled: false, referrals_enabled: false })
  await step(p, 'rewards: both switched off shows neither', async () => { await arrive(w, '/' + biz.slug + '/rewards', 'pts'); await p.waitForTimeout(2500); is('none', await p.locator('[data-bring-friend],[data-week-challenge]').count(), 0) })
  await w.close()
}
if (only.includes('staff')) {
  await db.del('staff_messages', 'id=not.is.null'); await db.del('team_kudos', 'id=not.is.null').catch(() => {}); await db.del('social_posts', 'id=not.is.null')
  await db.patch('staff_members', 'id=eq.' + staff.id, { start_date: yearsAgo(1, 2) }); await db.patch('staff_members', 'id=eq.' + others[0].id, { start_date: yearsAgo(3, 0), end_date: null })
  const w = await open('staff'), p = w.p
  await step(p, 'staff home: years here', async () => { await arrive(w, '/staff/portal', '[data-years]'); await p.getByText('3 years here').scrollIntoViewIfNeeded(); await p.locator('[data-years]').screenshot({ path: `${out}/years.png` }) })
  await step(p, 'staff: say thanks to one person', async () => { await arrive(w, '/staff/portal/messages', 'Say thanks'); await p.getByRole('button', { name: 'Say thanks' }).click(); await p.getByText('Just the two of you').waitFor(); await p.getByRole('button', { name: new RegExp('^' + (others[0].preferred_name || others[0].first_name)) }).first().click(); await p.getByLabel('For what (optional)').fill('closing for me on Friday') })
  await step(p, 'staff: thanks sent', async () => { await p.getByRole('button', { name: 'Say thanks' }).last().click(); await p.getByText('Thanks sent.').waitFor(); const m = await db.rows('staff_messages', '&subject=eq.Kudos'); is('to one person', m.map(x => [x.recipient_id, x.is_broadcast]), [[others[0].id, false]]) })
  await step(p, 'staff: years switched off', async () => { await arrive(w, '/staff/portal/details', 'Years here'); await p.getByTestId('years-shown').click(); await p.getByText('Off. Nobody is told.').waitFor(); await arrive(w, '/staff/portal', '[data-years]'); is('not theirs', await p.locator('[data-years]').getByText('1 year here').count(), 0) })
  const photo = await sharp({ create: { width: 900, height: 700, channels: 3, background: '#c9a27a' } }).jpeg().toBuffer()
  await step(p, 'staff: a post drafted', async () => { await arrive(w, '/staff/portal/posts', 'Draft a post'); await p.locator('input[type=file]').first().setInputFiles({ name: 'toastie.jpg', mimeType: 'image/jpeg', buffer: photo }); await p.getByAltText('Your photo').waitFor(); await p.getByLabel('The words').fill('Toasties are on all day. Come in out of the rain.') })
  await step(p, 'staff: sent to the manager', async () => { await p.getByRole('button', { name: 'Send to my manager' }).click(); await p.getByText('Sent to your manager').waitFor(); await p.locator('[data-my-draft=waiting]').waitFor(); const s = await db.rows('social_posts'); is('a draft and nothing more', s.map(x => [x.status, x.approval_status, x.scheduled_for, x.published_at]), [['draft', 'pending', null, null]]) })
  await w.close()
}
if (only.includes('owner')) {
  const o = await open('boss'), p = o.p
  await step(p, 'owner: thanks between staff', async () => { await arrive(o, '/staff/team', '[data-thanks]') })
  await step(p, 'owner: takes it down', async () => { await p.locator('[data-thanks]').getByRole('button', { name: 'Remove' }).first().click(); await p.getByText('Taken down.').waitFor(); is('hidden', (await db.rows('staff_messages', '&subject=eq.Kudos'))[0].held_reason, 'removed') })
  await step(p, 'owner: the draft waits with a name on it', async () => { await arrive(o, '/dashboard/social', '[data-drafted-by]'); await p.locator('[data-post-from-sales]').scrollIntoViewIfNeeded(); await p.locator('[data-post-from-sales] option').nth(3).waitFor({ state: 'attached', timeout: 120000 }); await p.screenshot({ path: `${out}/post-from-sales.png` }); await p.locator('[data-drafted-by]').scrollIntoViewIfNeeded(); await p.screenshot({ path: `${out}/drafted-by.png` }) })
  await step(p, 'owner: approves it', async () => { await p.getByRole('button', { name: /Approve/ }).first().click(); for (let i = 0; i < 20 && (await db.rows('social_posts'))[0].approval_status !== 'approved'; i++) await p.waitForTimeout(500); is('approved, not posted', (await db.rows('social_posts')).map(x => [x.status, x.approval_status, x.published_at]), [['approved', 'approved', null]]) })
  const job = u(80), app = u(81); await db.del('agent_settings', 'agent_type=eq.team_hiring')
  await db.put('agent_settings', { business_id: biz.id, agent_type: 'team_hiring', enabled: false, updated_at: iso(0), config: { settings: { on: true, ai_on: false }, jobs: { [job]: { id: job, title: 'Barista', kind: 'casual', about: '', pay_from_cents: 3200, pay_to_cents: null, criteria: [], questions: [], over_18: false, open: false, created_at: iso(-60) } }, apps: { [app]: { id: app, v: 1, job_id: job, at: iso(-50), name: `${staff.first_name} ${staff.last_name}`, email: 'a@example.com', phone: '0400 000 000', about: 'Two years on the machine.', available: ['sat-am'], answers: {}, work_ok: true, over_18: null, file: null, stage: 'hired', history: [], notes: [{ at: iso(-45), text: 'Calm with a queue. Needs the milk shown once more.' }], interview: null, trial: { start: ymd(30) + 'T09:00', end: ymd(30) + 'T12:00', rate_cents: 3200, place: 'Here', answer: 'yes', seen: 'Good with regulars, slow on the till.' }, offer: null, summary: null, reason: null, told: false, staff_member_id: staff.id } } } })
  await step(p, 'owner: look back on a hire', async () => { await arrive(o, '/dashboard/staff/hiring', /Closed \(1\)/); await p.getByText('Closed (1)').click(); await p.getByRole('button', { expanded: false }).filter({ hasText: staff.first_name }).first().click(); await p.getByRole('button', { name: 'Look back on this hire' }).click(); await p.locator('[data-look-back]').waitFor(); await p.getByText('Good with regulars').last().waitFor(); await p.locator('[data-look-back]').screenshot({ path: `${out}/look-back.png` }) })
  await step(p, 'owner: shops nearby switch', async () => { await arrive(o, '/dashboard/customer-app', 'Shops nearby'); await p.getByRole('switch', { name: 'Shops nearby' }).scrollIntoViewIfNeeded() })
  await step(p, 'owner: settings logo shows the initials', async () => { await arrive(o, '/dashboard/settings', '[data-shop-mark]') })
  await o.close()
}
console.log(bad ? bad + ' to look at' : 'all steps passed'); process.exit(bad ? 1 : 0)
