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
  await o.goto(BASE + '/dashboard/watch'); await o.getByText('Store computer, live').waitFor(); await has('dock', /All apps/)
  for (let i = 0; i < 20 && !await o.evaluate(() => [...document.querySelectorAll('.replayer-wrapper iframe')].at(-1).contentDocument.querySelector('.al-stage canvas[data-pic]')); i++) await wait(1000)
  is('Aria’s character is there', await o.evaluate(() => { const d = [...document.querySelectorAll('.replayer-wrapper iframe')].at(-1).contentDocument, c = d.querySelector('.al-stage canvas'); return !c || (d.getElementById('mirror-pic-' + c.dataset.pic)?.textContent.length ?? 0) > 6000 }), true); await pill().waitFor(); await wait(1200); await shot('shop-watched'); await oshot('desktop')
})
await step('what happens in the shop happens on the owner’s phone: a window, then an item in the order', async () => {
  await dock('Till').click(); await wait(6000); await p.locator('.os-win').getByRole('button', { name: 'Fill the screen' }).click(); await wait(1500); await has('the Till', /Almond Croissant/)
  const till = p.frameLocator('iframe[title="Till"]'), count = async t => (await t).split('Almond Croissant').length; const before = await count(seen()); await till.getByText('Almond Croissant', { exact: true }).filter({ visible: true }).nth(1).click()
  const t0 = Date.now(); while (await count(seen()) <= before && Date.now() - t0 < 8000) await wait(60); console.log('     seen after', Date.now() - t0, 'ms'); is('the item reached the owner', await count(seen()) > before, true); await wait(900); await shot('shop-till'); await oshot('till')
})
await step('sealed on the way, and small', async () => { const l = await live(), s = l.filter(x => x.event === 'shop'); console.log('     ', s.length, 'messages,', Math.round(s.reduce((n, x) => n + x.size, 0) / 1024), 'KB, biggest', Math.round(Math.max(...s.map(x => x.size)) / 1024), 'KB'); is('nothing readable', l.some(x => /Croissant|Canopy|here|Store/.test(x.body)), false); is('under the limit', s.every(x => x.size < 256 * 1024), true) })
await step('a lost message mends itself', async () => { await live(1); await dock('Stock').click(); await wait(5000); await has('Stock', /Total Items|Low Stock/i); await oshot('mended') })
await step('locking hides the screen, and the PIN is never sent', async () => {
  await p.getByRole('button', { name: 'Lock', exact: true }).click(); await o.getByText(/The computer is locked/).waitFor(); await wait(1000); await live(); await p.locator('.os-people button').first().click(); for (const k of ['1', '2', '3']) await p.locator('.os-pad').getByRole('button', { name: k, exact: true }).click(); await wait(1500)
  is('screen messages while the PIN is typed', (await live()).filter(x => x.event === 'shop' && x.size > 600).length, 0); await oshot('locked'); await p.evaluate(() => localStorage.setItem('canopy.locked', '0')); await p.reload(); await wait(5000); const x = p.getByText('Just look around'); if (await x.count()) await x.click()
  await o.getByText('Store computer, live').waitFor(); await has('back', /All apps/); await has('the windows that were open fill in again', /Total Items|Low Stock/i); await has('and the Till', /Almond Croissant/); await wait(1500); await oshot('back')
})
const glass = o.locator('[data-glass]')
/** Where a thing in the shop is, on the owner's picture. */
const spot = async (text, sel = 'button,a,[data-product-id]', nth = 0) => o.evaluate(([text, sel, nth]) => {
  const g = document.querySelector('[data-glass]').getBoundingClientRect(), f = [...document.querySelectorAll('.replayer-wrapper iframe')].at(-1), by = g.width / f.clientWidth, hits = []
  const look = (d, x, y) => { for (const e of d.querySelectorAll(sel)) { const r = e.getBoundingClientRect(), t = (e.getAttribute('aria-label') ?? '') + ' ' + (e.textContent ?? '') + ' ' + (e.placeholder ?? ''); if (r.width && t.includes(text)) hits.push([g.left + (x + r.left + r.width / 2) * by, g.top + (y + r.top + r.height / 2) * by]) } for (const i of d.querySelectorAll('iframe')) { const r = i.getBoundingClientRect(); if (r.width && i.contentDocument) look(i.contentDocument, x + r.left, y + r.top) } }
  look(f.contentDocument, 0, 0); return hits[nth]
}, [text, sel, nth])
/** The picture follows the shop by a moment, longer on a slow machine: wait for it, but not for ever. */
const tapAt = async (...a) => { let at = await spot(...a); for (const till = Date.now() + 15000; !at && Date.now() < till;) { await wait(400); at = await spot(...a) } if (!at) throw new Error('not on the owner’s picture: ' + a[0]); await o.evaluate(() => scrollTo(0, 0)); await o.mouse.click(...at) }
await step('only looking: a tap does nothing in the shop and nothing in the copy, and says so', async () => {
  const was = await p.locator('.os-win').count(), txt = (await seen()).length; await tapAt('Team'); await wait(1500); is('windows', await p.locator('.os-win').count(), was); await o.getByText(/only looking. Press/).waitFor(); is('the copy stayed', Math.abs((await seen()).length - txt) < 60, true); await live()
})
await step('the owner uses it: closes a window, opens the Till, rings up an item, all on the shop’s computer', async () => {
  await o.getByRole('button', { name: 'Use this computer' }).click(); await p.getByText('Owner is using this computer').waitFor()
  await p.locator('.os-win').evaluateAll(l => l.forEach(w => [...w.querySelectorAll('button')].find(b => /^Close /.test(b.getAttribute('aria-label') ?? ''))?.click())); await wait(1500)
  await tapAt('Till', '.os-dock button'); await p.locator('iframe[title="Till"]').waitFor(); await wait(6000); await has('Till', /Almond Croissant/)
  const till = p.frameLocator('iframe[title="Till"]'), t0 = Date.now(); await tapAt('Almond Croissant', '[data-product-id]'); await till.getByText(/Charge A\$13/).first().waitFor(); console.log('     on the shop’s till after', Date.now() - t0, 'ms'); await has('and back on the owner’s', /Charge A\$13/); console.log('     and seen by the owner after', Date.now() - t0, 'ms'); await wait(700); await oshot('using'); await shot('used')
})
await step('the owner types in a search box, and scrolls', async () => {
  const till = p.frameLocator('iframe[title="Till"]'); await tapAt('Search or scan', 'input'); await o.locator('form input').fill('Banana'); await oshot('typing'); await o.getByRole('button', { name: 'Put it in', exact: true }).click(); await wait(1500)
  is('typed', await till.getByPlaceholder(/Search or scan/).filter({ visible: true }).first().inputValue(), 'Banana'); await tapAt('Search or scan', 'input'); await o.locator('form input').fill(''); await o.getByRole('button', { name: 'Put it in', exact: true }).click(); await wait(1200)
  const y = () => till.locator('body').evaluate(() => Math.max(...[...document.querySelectorAll('*')].map(e => e.scrollTop))); const a = await y(); await o.getByRole('button', { name: 'Scroll down' }).click(); await wait(1200); console.log('     scrolled', a, '→', await y())
})
await step('something that changed meanwhile is not pressed', async () => {
  await live(50); const was = await p.locator('.os-win').count(); await p.locator('.os-dock').getByRole('button', { name: 'Stock', exact: true }).evaluate(b => { b.querySelector('span').textContent = 'Changed' }); await wait(700); await tapAt('Stock', '.os-dock button'); await wait(1200); is('windows', await p.locator('.os-win').count(), was); await live(); await o.getByRole('button', { name: 'Stop using it' }).click(); await p.reload(); await wait(6000)
  const x = p.getByText('Just look around'); if (await x.count()) await x.click(); await o.getByText('Store computer, live').waitFor()
})
await step('a PIN pad: the rest of the screen stays, the pad does not', async () => {
  await p.evaluate(() => { const d = document.querySelector('iframe[title="Till"]').contentDocument, x = d.createElement('div'); x.setAttribute('data-mirror-private', ''); x.className = 'mirror-pad'; x.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#222'; x.innerHTML = '<button>7</button><p>SECRETPAD</p>'; d.body.append(x) }); await wait(2500); await oshot('pad')
  const t = await seen(); is('the pad', /SECRETPAD/.test(t), false); is('the rest', /All apps/.test(t), true); await p.evaluate(() => document.querySelector('iframe[title="Till"]').contentDocument.querySelector('.mirror-pad').remove()); await wait(900)
})
await step('the Shop’s 3D picture reaches the owner', async () => {
  await dock('Shop').click(); await wait(12000); await shot('shop-3d'); await oshot('shop-3d-whole')
  // What is really on the owner's screen, not what is in the page: a copy with its scripts off holds a canvas without ever painting it.
  const colours = async (pg, clip) => { const u = (await pg.screenshot({ clip })).toString('base64'); return p.evaluate(async u => { const i = new Image(); i.src = 'data:image/png;base64,' + u; await i.decode(); const c = document.createElement('canvas'); c.width = c.height = 40; const g = c.getContext('2d'); g.drawImage(i, 0, 0, 40, 40); return new Set([...new Uint32Array(g.getImageData(0, 0, 40, 40).data.buffer)].map(v => v & 0xf0f0f0)).size }, u) }
  const r = await o.evaluate(() => { const g = document.querySelector('[data-glass]').getBoundingClientRect(), f = [...document.querySelectorAll('.replayer-wrapper iframe')].at(-1), by = g.width / f.clientWidth, c = [...f.contentDocument.querySelectorAll('.os-win canvas')].at(-1).getBoundingClientRect(); return { x: g.left + c.left * by, y: g.top + c.top * by + 12, width: c.width * by * .7, height: c.height * by - 14 } })
  const k = await colours(o, r); console.log('     colours painted on the owner’s screen', k); is('painted', k > 12, true); await o.getByRole('button', { name: 'Closer' }).click(); await wait(500); await oshot('shop-3d'); await o.getByRole('button', { name: 'Whole screen' }).click(); const l = (await live()).filter(x => x.event === 'shop'); console.log('     ', l.length, 'messages,', Math.round(l.reduce((a, x) => a + x.size, 0) / 1024), 'KB with 3D open')
})
await step('every app: what the shop sees, the owner sees', async () => {
  const words = d => { const all = d => (d?.body?.innerText ?? '') + ' ' + [...(d?.querySelectorAll('iframe') ?? [])].map(f => { try { return all(f.contentDocument) } catch { return '' } }).join(' '); return all(d) }; const bad = []
  for (const name of ['Today', 'Orders', 'Bookings', 'Gift Cards', 'Customers', 'Stock', 'Kitchen', 'Team', 'Suppliers', 'Reports', 'Money', 'Inbox', 'Marketing', 'Studio', 'Reviews', 'Files', 'POS settings', 'Settings']) {
    await p.locator('.os-win').evaluateAll(l => l.forEach(w => [...w.querySelectorAll('button')].find(b => /^Close /.test(b.getAttribute('aria-label') ?? ''))?.click())); await dock('All apps').click(); await p.getByPlaceholder('Find or ask anything').fill(name); await wait(300)
    const b = p.locator('.os-all').getByRole('button', { name, exact: true }).first(); if (!await b.count()) { console.log('      no app', name); await p.keyboard.press('Escape'); continue } await b.click(); await wait(7000)
    let s, miss; for (const till = Date.now() + 12000; ;) { s = (await p.evaluate(`(${words})(document)`)).split(/\s+/).filter(x => x.length > 3); const t = await seen(); miss = s.filter(x => !t.includes(x)); if (miss.length <= s.length * 0.1 || Date.now() > till) break; await wait(500) }
    const pics = await p.evaluate(() => { const all = d => [...d.querySelectorAll('canvas,video,img[src^="blob:"]')].map(e => e.tagName).concat([...d.querySelectorAll('iframe')].flatMap(f => { try { return f.contentDocument ? all(f.contentDocument) : ['OTHER SITE'] } catch { return ['OTHER SITE'] } })); return all(document) })
    console.log('     ', name.padEnd(13), s.length, 'words,', miss.length, 'missing', miss.slice(0, 6).join(' '), pics.length ? pics.join(',') : ''); if (miss.length > s.length * 0.1) { bad.push(name); await shot('differs-' + name); await oshot('differs-' + name) }
  }
  is('apps that differ', bad, [])
})
await step('closer, and back', async () => { await o.getByRole('button', { name: 'Closer' }).click(); await wait(500); await oshot('closer'); await o.getByRole('button', { name: 'Whole screen' }).click() })
await step('turned off in the shop: the owner’s page says there is nothing to see', async () => {
  await dock('All apps').click(); await p.getByPlaceholder('Find or ask anything').fill('Look'); await wait(400); await p.locator('.os-all').getByRole('button', { name: 'Look', exact: true }).click(); await wait(600); const off = p.locator('.os-look h3', { hasText: 'Let the owner watch' }).locator('xpath=following-sibling::div[1]').getByRole('button', { name: 'Off' }); await off.scrollIntoViewIfNeeded(); await shot('setting'); await off.click()
  await pill().waitFor({ state: 'hidden' }); await o.getByText(/No computer in the shop/).waitFor(); await p.locator('.os-look').getByRole('button', { name: 'On', exact: true }).click(); await o.getByText('Store computer, live').waitFor({ timeout: 25000 })
})
await step('the owner leaves: the shop stops sending', async () => { await o.close(); await pill().waitFor({ state: 'hidden', timeout: 45000 }); await live(); await wait(3000); is('messages', (await live()).length, 0) })
await step('signed out, there is no key', async () => { const r = await fetch(BASE + '/api/canopy/mirror'); is('status', r.status, 401) })
await finish()
