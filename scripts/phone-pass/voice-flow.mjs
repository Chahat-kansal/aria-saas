// ARIA-PHONE-8 — he says it and she does it in front of him: a real page of Aria's own, pressed by her, with the phone's ears, its voice and the model imitated.
//   CHROME=<chrome> node scripts/phone-pass/voice-flow.mjs --out <dir>   (start.sh must be running)
import { mkdirSync } from 'node:fs'
import { seedWaiting } from './phone-seed.mjs'
import { chromium } from 'playwright-core'
const i = process.argv.indexOf('--out'), out = i < 0 ? '/tmp/phone-voice' : process.argv[i + 1], BASE = 'http://127.0.0.1:3199', FAKE = 'http://127.0.0.1:54399'
mkdirSync(out, { recursive: true }); await fetch(FAKE + '/__reset', { method: 'POST', body: '{}' })
const s = await (await fetch(FAKE + '/__session')).json(); await seedWaiting(FAKE)
const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], headless: true })
let bad = 0; const ok = (n, y, more = '') => { if (!y) bad++; console.log(y ? 'ok  ' : 'FAIL', n, more) }
for (const [w, h, dark] of [[390, 800, false], [360, 640, true]]) {
  const c = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, colorScheme: dark ? 'dark' : 'light', timezoneId: 'Australia/Melbourne', locale: 'en-AU', bypassCSP: true, serviceWorkers: 'block' })
  await c.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(s)).toString('base64url'), url: BASE }])
  await c.addInitScript(() => { try { for (const k of ['aria_tour_done', 'aria_tour_completed', 'aria-tour-seen', 'pwa-install-dismissed', 'aria_install_dismissed']) localStorage.setItem(k, '1') } catch { /* none */ } window.__open = []; window.open = u => { window.__open.push(u); return null } })
  // the phone: what he says is put in __words, what she says is written down in __spoke
  await c.addInitScript(() => { if (window.self !== window.top) return; window.__cmd = []; window.__spoke = []; window.__words = []; window.__ear = null; window.__siteAt = null
    window.__tellHer = t => { if (window.__ear) { const f = window.__ear; window.__ear = null; window.dispatchEvent(new CustomEvent('aria-part', { detail: t })); setTimeout(() => f(t), 120) } else window.__words.push(t) }
    const SITE = { title: 'Fly', text: 'Jetstar 7:00 am $89 direct. Passenger name', url: 'https://fly.example.com/book', items: [{ n: 0, tag: 'button', type: 'submit', text: 'Confirm booking', href: '', name: '', value: '', form: '', search: false }] }
    const A = { apps: () => [], isHome: () => true, can: () => ['panel', 'level', 'system', 'torch', 'voice', 'site'], net: () => ({ wifi: true }), levels: () => ({ bright: 50, volume: 60 }), torchOn: () => false, about: () => ({ name: 'Phone', battery: 70 }), may: () => ({ mic: true }), speak: o => { window.__spoke.push(o.text); return true }, hush: () => true, hear: () => window.__words.length ? window.__words.shift() : new Promise(r => { window.__ear = r }), hearStop: () => { const f = window.__ear; window.__ear = null; f?.(null); return true },
      siteOpen: o => { window.__siteAt = o; return true }, siteRead: () => SITE, siteSpot: () => ({ l: 40, t: 120, w: 200, h: 44 }), siteWords: () => 'Confirm booking', sitePress: () => true, siteClose: () => { window.__siteAt = null; return true } }
    const port = { onmessage: null, postMessage(m) { const q = JSON.parse(m); window.__cmd.push([q.cmd, q.arg]); const f = A[q.cmd]; setTimeout(async () => { const r = f ? await f(q.arg) : true; port.onmessage?.({ data: JSON.stringify({ id: q.id, result: r ?? null }) }) }, 30) } }; window.AriaPhone = port })
  const p = await c.newPage(); p.setDefaultTimeout(60000); const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 200)))
  const tag = w + (dark ? '-dark' : ''), shot = n => p.screenshot({ path: `${out}/${tag}-${n}.png` }), rest = ms => p.waitForTimeout(ms), spoke = () => p.evaluate(() => window.__spoke.join(' | ')), heSays = t => p.evaluate(x => window.__tellHer(x), t), until = async (f, ms = 30000) => { for (const t0 = Date.now(); Date.now() - t0 < ms; await rest(150)) if (await f()) return true; return false }
  const posts = []; p.on('request', r => { if (r.method() !== 'GET' && /\/api\/(pos|owner\/pilot)/.test(r.url())) posts.push([r.method(), new URL(r.url()).pathname, r.postData()]) })
  await p.goto(BASE + '/owner/sip-test/phone', { timeout: 400000 }); await p.locator('.ap-glance').waitFor(); await rest(900); await p.evaluate(() => window.dispatchEvent(new Event('aria-home')))
  await p.getByRole('button', { name: 'Swipe up to open' }).tap(); await p.locator('.ap-glance').waitFor({ state: 'detached', timeout: 9000 }).catch(() => {}); await rest(900)

  // ── a panel the phone took the touch away from does not stay half way ──
  const t = await c.newCDPSession(p), touch = (type, pts) => t.send('Input.dispatchTouchEvent', { type, touchPoints: pts })
  const where = () => p.evaluate(() => { const e = document.querySelector('[data-panel=library]'); if (!e) return 'shut'; const r = e.getBoundingClientRect(); return r.top < 40 ? 'open' : r.top >= innerHeight - 1 ? 'shut' : Math.round(r.top) })
  const settled = async () => { await rest(1100); return where() }
  for (const [name, take] of [['a second finger (a three-finger screenshot)', async () => { await touch('touchStart', [{ x: w / 2, y: h * 0.75, id: 0 }, { x: w / 2 + 60, y: h * 0.75, id: 1 }]) }], ['the phone taking the touch', async () => touch('touchCancel', [])], ['the app losing the screen', async () => p.evaluate(() => window.dispatchEvent(new Event('blur')))]]) {
    await p.getByRole('button', { name: 'Search and all apps' }).tap(); await rest(900)
    await touch('touchStart', [{ x: w / 2, y: 30, id: 0 }]); for (let y = 30; y < h * 0.75; y += 24) { await touch('touchMove', [{ x: w / 2, y, id: 0 }]); await rest(12) }
    const mid = await where(); await take(); const at = await settled(); await touch('touchEnd', []).catch(() => {})
    ok('Search is not left half way by ' + name, typeof mid === 'number' && (at === 'open' || at === 'shut'), mid + ' then ' + at)
    if (await where() !== 'shut') { await p.keyboard.press('Escape'); await rest(900) }
  }

  // ── he says it, she does it ──
  let brain = () => null; const seen = []
  await p.route('**/api/owner/pilot', async r => { const q = r.request().postDataJSON(); seen.push(q); const m = brain(q); return r.fulfill({ json: m ? { move: m.move, note: m.note } : { move: null, note: '' } }) })
  let plan = { say: 'I’ll make that promotion now.', question: null, steps: [{ do: 'show', goal: 'Make a 10% off promotion called Rainy day for everything' }] }; await p.route('**/api/owner/phone-assistant', r => r.fulfill({ json: { plan } }))
  const find = (q, re) => q.page.items.find(x => re.test(x.text + ' ' + x.name))
  let k = 0; brain = q => { const on = (re, o) => { const x = find(q, re); if (!x) console.log('     not seen', re, q.page.items.map(v => v.text + '/' + v.name).join(' ; ').slice(0, 900)); return x ? { ...o, n: x.n } : { do: 'scroll' } }
    return ([() => ({ move: { do: 'go', page: '/dashboard/promotions' }, note: 'Opening promotions' }), () => ({ move: on(/New promo/, { do: 'click' }), note: 'Starting a new one' }), () => ({ move: on(/^ ?Name/, { do: 'type', text: 'Rainy day', enter: false }), note: 'Giving it a name' }), () => ({ move: on(/Discount %/, { do: 'type', text: '10', enter: false }), note: 'Ten per cent off' }), () => ({ move: on(/Create promotion/, { do: 'click' }), note: 'Saving it' }), () => ({ move: { do: 'done', say: 'Done. Rainy day is on.', options: [] }, note: '' })][k++] ?? (() => ({ move: { do: 'done', say: 'Done.', options: [] }, note: '' })))() }
  await p.locator('.ap-say').tap(); await rest(1500); ok('one tap and she listens', await p.locator('.as-live[data-mode=hear]').isVisible()); await shot('1-listening')
  ok('her bar fits', await p.locator('.as-strip').evaluate(e => { const r = e.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight + 1 && [...e.querySelectorAll('button')].every(x => x.getBoundingClientRect().height >= 44) }))
  await heSays('make a rainy day promotion ten per cent off everything'); ok('what he says is shown as he says it', await until(async () => (await p.locator('.as-line').innerText()).includes('rainy day'), 3000))
  ok('she says what she will do', await until(async () => (await spoke()).includes('I’ll make that promotion now')))
  const stood = []; for (const t0 = Date.now(); Date.now() - t0 < 90000 && !(await spoke()).includes('Rainy day is on'); await rest(90)) { const m = await p.evaluate(() => { const e = document.querySelector('.as-mark'); if (!e || !('on' in e.dataset)) return null; const r = e.getBoundingClientRect(), f = document.querySelector('.ap-win[data-on] iframe'), b = f.getBoundingClientRect(), k = b.width / f.offsetWidth, under = f.contentDocument.elementsFromPoint((r.left + r.width / 2 - b.left) / k, (r.top + r.height / 2 - b.top) / k).find(x => x.hasAttribute('data-aria-n')); return [Math.round(r.left), Math.round(r.top), document.querySelector('.as-line')?.innerText, under?.textContent?.trim().slice(0, 30) || under?.getAttribute('placeholder') || ''] }); if (m && String(stood.at(-1)) !== String(m)) { stood.push(m); await shot('2-work-' + stood.length) } }
  ok('and stood on the right one each time', [['Starting a new one', 'New promo'], ['Giving it a name', 'Happy Hour'], ['Ten per cent off', 'e.g. 20'], ['Saving it', 'Create promotion']].every(([n, x]) => { const l = stood.find(v => v[2] === n); return l && l[3].includes(x) }), JSON.stringify(stood))
  ok('she went to every button she pressed', stood.length >= 4, JSON.stringify(stood)); ok('and told him how it went', (await spoke()).includes('Rainy day is on'))
  const made = posts.find(x => x[1] === '/api/pos/promotions'); ok('the promotion was really saved by the page itself', !!made && JSON.parse(made[2]).name === 'Rainy day' && String(JSON.parse(made[2]).discount_percent) === '10', made?.[2]?.slice(0, 200)); await shot('3-done')
  ok('the page’s own little Aria stepped aside', await p.evaluate(() => { const d = document.querySelector('.ap-win[data-on] iframe')?.contentDocument; return !!d && [...d.querySelectorAll('.al-desk')].every(e => getComputedStyle(e).display === 'none') }))
  ok('then she listens again', await until(() => p.locator('.as-live[data-mode=hear]').isVisible(), 8000))

  // ── what reaches people is asked about; money and deleting are his ──
  const button = (text, n = 'x') => p.evaluate(([t2, id]) => { const d = document.querySelector('.ap-win[data-on] iframe').contentDocument, e = d.createElement('button'); e.textContent = t2; e.id = id; e.style.cssText = 'position:fixed;left:30px;top:120px;height:44px;z-index:99999'; e.onclick = () => { window['__' + id] = (window['__' + id] ?? 0) + 1 }; d.body.append(e) }, [text, n])
  const pressed = n => p.evaluate(x => window['__' + x] ?? 0, n), one = re => { let j = 0; brain = q => j++ === 0 ? { move: { do: 'click', n: find(q, re)?.n ?? 99 }, note: 'Nearly there' } : { move: { do: 'done', say: 'That’s finished.', options: [] }, note: '' } }
  plan = { ...plan, say: '' }; await button('Send to 42 customers', 'send'); one(/Send to 42/); await heSays('send it to everyone')
  ok('she asks first, in the button’s own words', await until(async () => (await spoke()).includes('“Send to 42 customers”'), 20000)); await shot('4-ask'); await rest(1200); ok('and has pressed nothing', await pressed('send') === 0)
  await heSays('no'); ok('no means no', await until(async () => (await spoke()).includes('I didn’t press it'), 8000) && await pressed('send') === 0)
  one(/Send to 42/); await until(() => p.locator('.as-live[data-mode=hear]').isVisible()); await p.evaluate(() => window.__spoke = []); await heSays('okay send it'); await until(async () => (await spoke()).includes('“Send to 42')); await heSays('yes'); ok('yes presses it, once', await until(async () => await pressed('send') === 1, 8000)); await rest(1500); ok('only once', await pressed('send') === 1)
  await button('Pay $214.00', 'pay'); one(/Pay \$214/); await until(() => p.locator('.as-live[data-mode=hear]').isVisible()); await p.evaluate(() => window.__spoke = []); await heSays('pay the supplier'); ok('money is his', await until(async () => (await spoke()).includes('Money is yours to press'))); await shot('5-his')
  await heSays('yes'); await until(async () => (await spoke()).includes('yours to press. Tell me')); ok('even a spoken yes does not press it', await pressed('pay') === 0); await p.getByRole('button', { name: 'Leave it' }).tap(); await rest(1500); ok('and she leaves it', await pressed('pay') === 0)

  // ── a website, in the Android app ──
  plan = { say: '', question: null, steps: [{ do: 'errand', kind: 'flight', title: 'Flight to Sydney', ask: 'Book the 7 am to Sydney', from: 'Melbourne', to: 'Sydney', date: '2027-01-08', back: '', people: 1, place: '' }] }; one(/Confirm booking/)
  await until(() => p.locator('.as-live[data-mode=hear]').isVisible()); await p.evaluate(() => window.__spoke = []); await heSays('book the seven am to Sydney')
  ok('the website opens in the gap above her bar', await until(() => p.evaluate(() => !!window.__siteAt && window.__siteAt.t > 30 && window.__siteAt.h > 180 && window.__siteAt.url.startsWith('https://'))), JSON.stringify(await p.evaluate(() => window.__siteAt)))
  ok('and she asks before the booking', await until(async () => (await spoke()).includes('“Confirm booking”'))); await shot('6-website'); ok('nothing pressed yet', !(await p.evaluate(() => window.__cmd.some(x => x[0] === 'sitePress'))))
  await p.getByRole('button', { name: 'Yes', exact: true }).tap(); ok('a thumb on Yes works too', await until(() => p.evaluate(() => window.__cmd.some(x => x[0] === 'sitePress')), 8000)); await rest(2500)
  await p.getByRole('button', { name: 'Close the website' }).tap().catch(() => {}); await rest(900); ok('closing it gives the phone back', await p.evaluate(() => !window.__siteAt && !document.documentElement.classList.contains('as-web')))
  await p.getByRole('button', { name: 'End', exact: true }).tap(); await rest(900); ok('End ends it', await p.locator('.as-live').count() === 0); await shot('7-after')
  ok('no errors on the page', !errs.length, errs.join(' / ')); await c.close()
}
await b.close(); console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0)
