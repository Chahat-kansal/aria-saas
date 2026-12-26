// Bar 2 — switched off means off: the owner in 2 taps, every address refuses, the calendar stops, nothing turns it back on; and I can sign out all my phones in 2 taps.
import { found, go, must, page, PAGES, phone, portalRoutes, reload, sel, settle, taps } from '../lib.mjs'

export default async function (t) {
  const { db, me, call, asOwner, boss, secondSession } = t, on = async () => (await db.rows('staff_members', `&id=eq.${me.id}`))[0].portal_enabled
  const feed = (await call('POST', '/api/staff/portal/calendar')).body.path
  t.stored('before: the login works and the calendar address answers', (await call('GET', '/api/staff/portal/home')).status === 200 && (await call('GET', feed)).status === 200, 'both answer', 'both answer')
  // The address the app asks "may I still be signed in?" answers with one word, and "off" is that word: it is a refusal.
  // ── nothing turns it back on (the data is switched off straight in the table, so this is judged whether or not the owner's button exists) ──
  await db.patch('staff_members', `id=eq.${me.id}`, { portal_enabled: false }); await db.patch('staff_invites', `staff_member_id=eq.${me.id}`, { status: 'accepted' }).catch(() => {})
  const routes = portalRoutes().filter(r => r.path.includes('/portal/') || /payslips|early-pay/.test(r.path)), back = [], open = []
  for (const r of routes) for (const m of r.methods) { const a = await call(m, r.path, m === 'GET' ? undefined : {}); if (await on()) { back.push(`${m} ${r.path.replace('/api/staff/', '')}`); await db.patch('staff_members', `id=eq.${me.id}`, { portal_enabled: false }) } if (a.status < 400 && !/kiosk/.test(r.path) && !(/session/.test(r.path) && a.body.state && a.body.state !== 'ok' && Object.keys(a.body).length === 1)) open.push(`${m} ${r.path.replace('/api/staff/', '')} ${a.status}`) }
  t.stored('no address turns a switched-off login back on', back.length === 0, back.length ? back.join(', ') : `${routes.length} addresses tried`, 'none')
  t.stored('every address refuses a switched-off login', open.length === 0, open.length ? open.slice(0, 6).join('; ') : `${routes.length} addresses, all refuse`, 'all refuse')
  t.stored('the calendar address stops', (await call('GET', feed)).status === 404, `answers ${(await call('GET', feed)).status}`, '404')
  await db.patch('staff_members', `id=eq.${me.id}`, { portal_enabled: true })

  // ── the owner's switch ──
  const w = await phone(t, { session: t.bossSession }), p = w.p, tap = taps(), path = `/dashboard/staff/${me.id}`
  await asOwner(async () => {
    await go(w, path, 1500); const b = await found(p, 'login-off', {}, 15000)
    await tap.press(b); await tap.press(await found(p, 'login-off-confirm')); await p.waitForTimeout(2500)
  })
  const at = Date.now(); let refused = 0; while (Date.now() - at < 60000) { refused = (await call('GET', '/api/staff/portal/home')).status; if (refused >= 400) break; await p.waitForTimeout(2000) }
  await t.sabotage('the login is quietly switched on again', () => db.patch('staff_members', `id=eq.${me.id}`, { portal_enabled: true }))
  t.stored('the owner switches it off in 2 taps', (await on()) === false && tap.n <= 2, `stored ${(await on()) ? 'on' : 'off'} after ${tap.n} taps`, 'off, 2 taps')
  t.stored('and it is refused within 60 seconds', refused >= 400 && (await call('GET', '/api/staff/portal/home')).status >= 400, refused >= 400 ? `refused after ${Math.round((Date.now() - at) / 1000)} s` : 'still open after 60 s', 'refused')
  await asOwner(async () => { await reload(t, w, 1500); const says = /[^.]*\b(app|login|access)\b[^.]*\bis off\b[^.]*\./i.exec(await page(p))?.[0] ?? ''; t.shown('the owner sees it is off', !!says, says.slice(-60) || 'nothing says it is off', 'off, in words')
    await (await found(p, 'login-on')).click(); await p.waitForTimeout(2500) })
  // Signed in again on a new phone it works; the old phone's login stays out.
  const fresh = await secondSession(2), old = (await call('GET', '/api/staff/portal/home')).status, now = (await call('GET', '/api/staff/portal/home', undefined, { session: fresh })).status
  t.stored('the owner can switch it on again, and a new sign-in works while the old phone stays out', (await on()) === true && now === 200 && old >= 400, `${(await on()) ? 'on' : 'still off'}; new sign-in ${now}, old phone ${old}`, 'on, 200, refused')

  // ── a lost phone: two phones signed in, one signs both out ──
  await new Promise(r => setTimeout(r, 1500)); const lost = await secondSession(3), mine = await secondSession(4), here = await phone(t, { session: mine }), other = await phone(t, { session: lost }), tap2 = taps()
  await go(other, PAGES.home); await go(here, PAGES.more)
  await tap2.press(await found(here.p, 'sign-out-all')); await tap2.press(await found(here.p, 'sign-out-all-confirm')); await here.p.waitForTimeout(3000)
  const gone = (await call('GET', '/api/staff/portal/home', undefined, { session: lost })).status
  t.stored('2 taps sign out every phone', gone >= 400 && tap2.n <= 2, `the other phone's login answers ${gone} after ${tap2.n} taps`, 'refused, 2 taps')
  await reload(t, other, 2500); for (let i = 0; i < 22 && !/\/staff\/login/.test(other.p.url()); i++) await other.p.waitForTimeout(3000); await settle(other.p)
  t.shown('the other phone asks to sign in again', /sign in/i.test(await page(other.p)) && !/Next shift/.test(await page(other.p)), (await page(other.p)).slice(0, 80), 'sign in')
  t.measured(`${routes.length} addresses: ${back.length} turn it back on, ${open.length} still answer; owner ${tap.n} taps; sign out everywhere ${tap2.n} taps`)
}
