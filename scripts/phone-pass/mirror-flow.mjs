// CANOPY-MIRROR-1 — two browsers: the shop's computer and the owner's phone. Needs the built app and fake-supabase (see canopy-flow.mjs).
import { p, b, BASE, FAKE, out, shot, step, is, finish } from './till-browser.mjs'
const wait = ms => p.waitForTimeout(ms), live = async (drop = 0) => (await fetch(`${FAKE}/__live?drop=${drop}`)).json(), dock = n => p.locator('.os-dock').getByRole('button', { name: n, exact: true }), pill = () => p.getByText('Owner is watching')
const c2 = await b.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, timezoneId: 'Australia/Perth', serviceWorkers: 'block', bypassCSP: true })
await c2.addCookies(await p.context().cookies()); await c2.route('**/*', r => (/^(data|blob|about):/.test(r.request().url()) || r.request().url().startsWith(BASE) || r.request().url().startsWith(FAKE) ? r.continue() : r.abort()))
const o = await c2.newPage(); o.setDefaultTimeout(20000); o.on('pageerror', e => console.log('     owner page error:', String(e.message).slice(0, 200)))
const seen = () => o.evaluate(() => { const all = d => (d?.body?.innerText ?? '') + [...(d?.querySelectorAll('iframe') ?? [])].map(f => all(f.contentDocument)).join('\n'); return all([...document.querySelectorAll('.replayer-wrapper iframe')].at(-1)?.contentDocument) })
const has = async (what, re, ms = 15000) => { const till = Date.now() + ms; let t = ''; while (Date.now() < till) { t = await seen(); if (re.test(t)) return; await wait(300) } throw new Error(`${what}: not on the owner’s screen. Saw: ${t.replace(/\s+/g, ' ').slice(0, 300)}`) }
const oshot = n => o.screenshot({ path: `${out}/owner-${n}.png` })

await step('the shop sends nothing while nobody watches', async () => {
  await p.goto(BASE + '/canopy'); await wait(5000); const x = p.getByText('Just look around'); if (await x.count()) await x.click(); await live(); await wait(4000)
  is('messages', (await live()).length, 0); is('no notice', await pill().count(), 0)
})
await step('the owner opens Watch the shop and sees the desktop', async () => {
  await o.goto(BASE + '/dashboard/watch'); await o.getByText('Store computer, live').waitFor(); await has('dock', /All apps/); await pill().waitFor(); await wait(1200); await shot('shop-watched'); await oshot('desktop')
})
await step('what happens in the shop happens on the owner’s phone: a window, then an item in the order', async () => {
  await dock('Till').click(); await wait(6000); await p.locator('.os-win').getByRole('button', { name: 'Fill the screen' }).click(); await wait(1500); await has('the Till', /Almond Croissant/)
  const till = p.frameLocator('iframe[title="Till"]'), count = async t => (await t).split('Almond Croissant').length; const before = await count(seen()); await till.getByText('Almond Croissant', { exact: true }).filter({ visible: true }).nth(1).click()
  const t0 = Date.now(); while (await count(seen()) <= before && Date.now() - t0 < 8000) await wait(60); console.log('     seen after', Date.now() - t0, 'ms'); is('the item reached the owner', await count(seen()) > before, true); await wait(900); await shot('shop-till'); await oshot('till')
})
await step('sealed on the way, and small', async () => { const l = await live(), s = l.filter(x => x.event === 'shop'); console.log('     ', s.length, 'messages,', Math.round(s.reduce((n, x) => n + x.size, 0) / 1024), 'KB, biggest', Math.round(Math.max(...s.map(x => x.size)) / 1024), 'KB'); is('nothing readable', l.some(x => /Croissant|Canopy|here|Store/.test(x.body)), false); is('under the limit', s.every(x => x.size < 256 * 1024), true) })
await step('a lost message mends itself', async () => { await live(1); await dock('Stock').click(); await wait(5000); await has('Stock', /Total Items|Low Stock/i); await oshot('mended') })
await step('locking hides the screen, and the PIN is never sent', async () => {
  await p.getByRole('button', { name: 'Lock' }).click(); await o.getByText(/The computer is locked/).waitFor(); await wait(1000); await live(); await p.locator('.os-people button').first().click(); for (const k of ['1', '2', '3']) await p.locator('.os-pad').getByRole('button', { name: k, exact: true }).click(); await wait(1500)
  is('screen messages while the PIN is typed', (await live()).filter(x => x.event === 'shop' && x.size > 600).length, 0); await oshot('locked'); await p.evaluate(() => localStorage.setItem('canopy.locked', '0')); await p.reload(); await wait(5000); const x = p.getByText('Just look around'); if (await x.count()) await x.click()
  await o.getByText('Store computer, live').waitFor(); await has('back', /All apps/); await has('the windows that were open fill in again', /Total Items|Low Stock/i); await has('and the Till', /Almond Croissant/); await wait(1500); await oshot('back')
})
await step('nothing the owner presses reaches the shop', async () => { const was = await p.locator('.os-win').count(); await o.mouse.click(190, 330); await o.mouse.click(120, 300); await wait(1200); is('windows', await p.locator('.os-win').count(), was) })
await step('closer, and back', async () => { await o.getByRole('button', { name: 'Closer' }).click(); await wait(500); await oshot('closer'); await o.getByRole('button', { name: 'Whole screen' }).click() })
await step('turned off in the shop: the owner’s page says there is nothing to see', async () => {
  await dock('All apps').click(); await p.getByPlaceholder('Find or ask anything').fill('Look'); await wait(400); await p.locator('.os-all').getByRole('button', { name: 'Look', exact: true }).click(); await wait(600); const off = p.locator('.os-look h3', { hasText: 'Let the owner watch' }).locator('xpath=following-sibling::div[1]').getByRole('button', { name: 'Off' }); await off.scrollIntoViewIfNeeded(); await shot('setting'); await off.click()
  await pill().waitFor({ state: 'hidden' }); await o.getByText(/No computer in the shop/).waitFor(); await p.locator('.os-look').getByRole('button', { name: 'On', exact: true }).click(); await o.getByText('Store computer, live').waitFor({ timeout: 25000 })
})
await step('the owner leaves: the shop stops sending', async () => { await o.close(); await pill().waitFor({ state: 'hidden', timeout: 45000 }); await live(); await wait(3000); is('messages', (await live()).length, 0) })
await step('signed out, there is no key', async () => { const r = await fetch(BASE + '/api/canopy/mirror'); is('status', r.status, 401) })
await finish()
