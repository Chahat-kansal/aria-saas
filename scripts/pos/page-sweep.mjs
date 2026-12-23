// POS-1 — every /pos page in the real app against the pretend database: does it open, fit, and does every main button do something?
//   node scripts/pos/page-sweep.mjs --out <dir> --base <app> --fake <db> [--widths 384,820] [--minutes 9] [route …]
// Resumes from <dir>/report.json. A button is pressed on a fresh page. It is "dead" when nothing changed: no request, no new words, no move.
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs'
import chromiumPack from '@sparticuz/chromium'
import { chromium } from 'playwright-core'
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : argv.splice(i, 2)[1] }
const BASE = opt('base', 'http://127.0.0.1:3399'), FAKE = opt('fake', 'http://127.0.0.1:54599'), out = opt('out', '/tmp/pos1-pages'), widths = opt('widths', '384,820').split(',').map(Number)
const stopAt = Date.now() + Number(opt('minutes', '9')) * 60_000, PER_PAGE = Number(opt('buttons', '14'))
mkdirSync(out, { recursive: true })
const file = out + '/report.json', report = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
const save = () => writeFileSync(file, JSON.stringify(report, null, 1))
const session = await (await fetch(FAKE + '/__session')).json()
let browser
const args = chromiumPack.args.filter(a => !/disable-web-security|single-process|no-zygote/.test(a))
async function open(w) {
  await browser?.close().catch(() => {})
  for (let n = 1; ; n++) try { browser = await chromium.launch({ executablePath: await chromiumPack.executablePath(), args, headless: true }); break } catch (e) { if (n > 3) throw e; await new Promise(r => setTimeout(r, 2000)) }
  const c = await browser.newContext({ viewport: { width: w, height: w < 500 ? 832 : 1100 }, hasTouch: true, isMobile: w < 500, timezoneId: 'Australia/Melbourne', locale: 'en-AU', reducedMotion: 'reduce', serviceWorkers: 'block', bypassCSP: true })
  await c.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(session)).toString('base64url'), url: BASE }])
  await c.addInitScript(() => { try {
    for (const k of ['aria_tour_done', 'aria_tour_completed', 'aria-tour-seen', 'pwa-install-dismissed', 'aria_install_dismissed']) localStorage.setItem(k, '1')
    localStorage.setItem('aria_pos_user', JSON.stringify({ id: 'owner', name: 'Sam Owner', role: 'owner', loginAt: Date.now() })); window.print = () => { document.title = 'printed ' + Date.now() }
  } catch { /* about:blank */ } })
  await c.route('**/*', r => (/^(data|blob):/.test(r.request().url()) || r.request().url().startsWith(BASE) || r.request().url().startsWith(FAKE) ? r.continue() : r.abort()))
  return c
}
/** The page's own content: the side menu, the floating helpers and the dev badge are the same everywhere. */
const inPage = () => {
  const chrome = 'aside,nav,[data-nextjs-toast],nextjs-portal,.aria-fab-talk,.aria-fab-brain,[class*="fab"]'
  const seen = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 4 && r.height > 4 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05 && r.right > 0 && r.left < innerWidth }
  const side = [...document.querySelectorAll('.pos-shell > div')].filter(e => e.querySelector('a[href="/pos/terminal"]') && !e.querySelector('h1'))
  const own = e => !e.closest(chrome) && !side.some(s => s.contains(e))
  return { list: [...document.querySelectorAll('button,[role=button],[role=switch],[role=tab]')].filter(e => seen(e) && own(e)), seen }
}
const facts = `(() => { const inPage = ${inPage}; const { list, seen } = inPage(); const vw = innerWidth
  const wide = [...document.querySelectorAll('main *, .pos-shell *, body > div *')].filter(e => seen(e) && e.getBoundingClientRect().right > vw + 2 && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())).filter(e => { for (let p = e.parentElement; p; p = p.parentElement) { const s = getComputedStyle(p); if ((/(auto|scroll)/.test(s.overflowX) || (/(hidden|clip)/.test(s.overflowX) && !e.closest('table') && s.textOverflow === 'ellipsis')) && p.scrollWidth > p.clientWidth + 1 && !p.querySelector('h1')) return false } return true })
  const rgb = c => { const m = c.match(/[\\d.]+/g); if (m && c.startsWith('color(')) return [+m[0] * 255, +m[1] * 255, +m[2] * 255, m[3] === undefined ? 1 : +m[3]]; return m ? [+m[0], +m[1], +m[2], m[3] === undefined ? 1 : +m[3]] : [0, 0, 0, 0] }
  const lum = c => { const f = c.slice(0, 3).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2] }
  const over2 = (t, b) => [0, 1, 2].map(i => t[i] * t[3] + b[i] * (1 - t[3]))
  const behind = e => { const st = []; for (let p = e; p; p = p.parentElement) { const s = getComputedStyle(p); if (s.backgroundImage !== 'none') return null; const c = rgb(s.backgroundColor); if (c[3] > 0) st.push(c); if (c[3] === 1) break } let b = [14, 20, 18]; for (const c of st.reverse()) b = over2(c, b); return b }
  const pale = [...document.querySelectorAll('body *')].filter(e => seen(e) && !e.closest('nextjs-portal,button:disabled') && [...e.childNodes].some(n => n.nodeType === 3 && /[\\w$]{2}/.test(n.textContent))).filter(e => { const b = behind(e); if (!b) return false; const t = over2(rgb(getComputedStyle(e).color), b), x = lum(t), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) < 2 })
  return { title: (document.querySelector('h1,h2')?.textContent ?? '').trim().slice(0, 60), words: document.body.innerText.trim().length, over: Math.max(0, document.documentElement.scrollWidth - vw), pale: [...new Set(pale.map(e => e.textContent.trim().slice(0, 30)))].slice(0, 8), cut: [...new Set(wide.map(e => e.textContent.trim().slice(0, 40)))].slice(0, 6),
    small: vw < 500 ? list.filter(e => e.getBoundingClientRect().height < 39.5).length : 0, raw: (document.body.innerText.match(/\\b(undefined|NaN|\\[object Object\\]|Invalid Date|Infinity)\\b|\\d{4}-\\d\\d-\\d\\dT[\\d:.]+Z?/g) ?? []).slice(0, 5),
    buttons: list.map((e, i) => ({ i, t: (e.getAttribute('aria-label') || e.innerText || e.title || '').replace(/\\s+/g, ' ').trim().slice(0, 40), off: !!e.disabled || e.getAttribute('aria-disabled') === 'true' })) } })()`
const state = `(() => { const v = [...document.querySelectorAll('input,textarea,select')].map(e => e.value + e.checked).join('|'); const a = document.activeElement; return location.href + document.title + document.body.innerText + v + document.querySelectorAll('*').length + [...document.querySelectorAll('button,[role=tab],[role=switch]')].map(e => e.getAttribute('style') + e.className + e.getAttribute('aria-pressed') + e.getAttribute('aria-checked')).join('') + (a?.tagName ?? '') })()`

for (const w of widths) for (const route of argv) {
  const key = route + ' @' + w
  if (report[key] && !report[key].crash) continue
  if (Date.now() > stopAt - 45_000) { console.log('TIME'); save(); await browser?.close().catch(() => {}); process.exit(3) }
  const c = await open(w), p = await c.newPage(), errs = [], bad = [], asked = [], said = []
  p.setDefaultTimeout(15_000)
  p.on('pageerror', e => { if (!/Lock broken|steal/.test(e.message)) errs.push(e.message.slice(0, 160)) }); p.on('download', () => said.push('download'))
  p.on('dialog', d => { said.push(d.type() + ': ' + d.message().slice(0, 90)); void d.accept(d.type() === 'prompt' ? '1' : undefined).catch(() => {}) }); p.on('popup', q => { said.push('new window'); void q.close().catch(() => {}) })
  p.on('request', r => { if (/\/api\/|\/rest\/v1|\/storage\//.test(r.url())) asked.push(r.method() + ' ' + r.url().replace(BASE, '').replace(FAKE, '').split('?')[0]) })
  p.on('response', r => { if (r.status() >= 400 && /\/api\/|\/rest\/v1/.test(r.url())) bad.push(r.status() + ' ' + r.request().method() + ' ' + r.url().replace(BASE, '').replace(FAKE, '').split('?')[0]) })
  const go = async first => { await p.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: first ? 180_000 : 60_000 }); await p.waitForLoadState('networkidle', { timeout: first ? 12_000 : 5000 }).catch(() => {}); await p.waitForTimeout(first ? 900 : 500) }
  try {
    await go(true)
    const f = await p.evaluate(facts), r = report[key] = { ...f, buttons: f.buttons.length, url: p.url().replace(BASE, ''), errs: [...new Set(errs)], bad: [...new Set(bad)], pressed: [] }
    await p.screenshot({ timeout: 60_000, path: `${out}/${route.replace(/\W+/g, '_')}-${w}.png` }); save()
    // One of each: a list repeats "Edit" on every row.
    const once = new Set(), todo = f.buttons.filter(b => { const k = b.t.replace(/[\d$.,]+/g, '#'); if (!b.t || once.has(k)) return false; once.add(k); return true })
    r.kinds = todo.length
    if (w === widths[0]) for (const b of todo.slice(0, PER_PAGE)) {
      if (Date.now() > stopAt - 20_000) { r.partial = true; break }
      if (b.off) { r.pressed.push({ t: b.t, r: 'off' }); continue }
      errs.length = bad.length = asked.length = said.length = 0
            const find = () => p.evaluateHandle(`(() => { const inPage = ${inPage}; const l = inPage().list; return l.find(e => (e.getAttribute('aria-label') || e.innerText || e.title || '').replace(/\\s+/g, ' ').trim().slice(0, 40) === ${JSON.stringify(b.t)}) })()`)
      // A list can take a while to come back after the reload.
      let h = (await find()).asElement(); for (let i = 0; !h && i < 12; i++) { await p.waitForTimeout(500); h = (await find()).asElement() }
      if (!h) { r.pressed.push({ t: b.t, r: 'gone' }); continue }
      const before = await p.evaluate(state)
      asked.length = 0
      const covered = await h.click({ timeout: 4000 }).then(() => null, e => String(e.message).split('\n')[0].slice(0, 90))
      await p.waitForTimeout(1100)
      const after = await p.evaluate(state).catch(() => 'moved'), changed = after !== before
      const x = { t: b.t, r: covered ? 'COVERED' : errs.length ? 'ERROR' : bad.length ? 'REFUSED' : changed || asked.length || said.length ? 'ok' : 'DEAD' }
      if (errs.length) x.errs = [...new Set(errs)]; if (bad.length) x.bad = [...new Set(bad)]; if (said.length) x.said = [...said]; if (p.url().replace(BASE, '') !== r.url) x.to = p.url().replace(BASE, '')
      const wrote = asked.filter(a => !a.startsWith('GET')); if (wrote.length) x.wrote = [...new Set(wrote)]
      r.pressed.push(x); save()
      if (changed || covered) await go(false)
    }
    save(); const n = k => r.pressed.filter(x => x.r === k).length
    console.log(key, r.over ? 'OVER ' + r.over : '', r.cut.length ? 'cut ' + r.cut.length : '', r.errs.length ? 'ERR' : '', r.bad.join(' '), `btn ${r.kinds} ok ${n('ok')} dead ${n('DEAD')} err ${n('ERROR')} ref ${n('REFUSED')} cov ${n('COVERED')}`)
  } catch (e) { report[key] = { ...(report[key] ?? {}), crash: String(e.message).split('\n')[0].slice(0, 200) }; save(); console.log(key, 'CRASH', report[key].crash) }
}
await browser?.close().catch(() => {}); save(); console.log('ALL')
