// PHONE-PASS — open every owner screen at phone and desktop width, measure it, photograph it.
//   node scripts/phone-pass/walk.mjs --out <dir> [--mode full|empty|error] [--widths 384,1280] [--base http://127.0.0.1:3199] [route …]
//   --resume skips what the report already has; --click 'Tab name|Button' opens a tab first; --parked walks the warehouse pages.
// Needs scripts/phone-pass/start.sh running (the real app against fake-supabase.mjs). No real data, no network.
import { mkdirSync, writeFileSync, readdirSync, statSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import chromiumPack from '@sparticuz/chromium'
import { chromium } from 'playwright-core'

const root = fileURLToPath(new URL('../../', import.meta.url))
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : argv.splice(i, 2)[1] }
const out = opt('out', null), mode = opt('mode', 'full'), widths = opt('widths', '384,1280').split(',').map(Number), BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399'), click = opt('click', ''), slow = Number(opt('wait', '1800')), resume = argv.includes('--resume') && !!argv.splice(argv.indexOf('--resume'), 1)
if (!out) { console.error('--out <dir> is required'); process.exit(2) }
mkdirSync(out, { recursive: true })

/** Owner menu order first (Sidebar.tsx), then every other page under src/app/dashboard, then the owner app. */
export function routes() {
  const side = readFileSync(join(root, 'src/components/dashboard/Sidebar.tsx'), 'utf8')
  const menu = ['/dashboard', '/dashboard/ask-aria', '/dashboard/staff', '/dashboard/customers', '/dashboard/loyalty', '/dashboard/bookings', '/dashboard/weekly-reports', '/dashboard/settings', '/dashboard/autopilot', '/dashboard/inventory', ...[...side.matchAll(/href: '(\/dashboard[^'#]*)'/g)].map(m => m[1])]
  const found = []
  const go = (d, r) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) go(p, r + '/' + f); else if (f === 'page.tsx') found.push(r) } }
  go(join(root, 'src/app/dashboard'), '/dashboard'); go(join(root, 'src/app/owner'), '/owner')
  const h = s => { let n = 2166136261; for (const c of s) { n ^= c.charCodeAt(0); n = Math.imul(n, 16777619) } return (n >>> 0).toString(16).padStart(8, '0') + '-0000-4000-8000-000000000002' }
  const idFor = { '/dashboard/staff/[id]': h('staff_members'), '/dashboard/customers/[id]': h('pos_customers'), '/dashboard/staff/payroll/[id]': h('pay_runs'), '/dashboard/wholesale/[id]': h('wholesale_orders'), '/dashboard/wholesale/[id]/review': h('wholesale_orders'), '/dashboard/aria/mini-apps/[id]': h('aria_task_outputs') }
  const rest = found.sort().map(r => r.replace('[slug]', 'sip-test').replace(/\[id\]/, () => idFor[r] ?? h(r)))
  const all = [...new Set([...menu, ...rest])].filter(r => !/\/(debug|dev\/motion)$/.test(r)), last = r => /\/(warehouse|visa)/.test(r) // the parked vertical is walked only with --parked
  return process.argv.includes('--parked') ? all.filter(last) : all.filter(r => !last(r))
}

const measure = () => {
  const vw = document.documentElement.clientWidth, name = e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + ' "' + (e.getAttribute('aria-label') || e.textContent || e.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 40) + '"'
  const seen = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && Number(s.opacity) > 0.05 && !e.closest('[aria-hidden="true"]') }
  const scroller = e => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p); if (/(auto|scroll)/.test(s.overflowX) && p.scrollWidth > p.clientWidth + 1) return p } return null }
  const clipper = e => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p); if (/(auto|scroll)/.test(s.overflowX)) return null; if (/(hidden|clip)/.test(s.overflowX)) { const r = p.getBoundingClientRect(); if (e.getBoundingClientRect().right > r.right + 2) return p } } return null }
  const rgb = s => { const m = s.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0]; return m.length < 4 ? [...m.slice(0, 3), 1] : m }
  const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  const over = (a, b) => a.slice(0, 3).map((v, i) => v * a[3] + b[i] * (1 - a[3]))
  const bg = e => { const stack = []; for (let p = e; p; p = p.parentElement) { const s = getComputedStyle(p); if (s.backgroundImage !== 'none' && !/^linear-gradient\((?:[^,]*, )?rgba?\([^)]*, 0(\.0\d*)?\)/.test(s.backgroundImage)) return null; const c = rgb(s.backgroundColor); if (c[3] > 0) { stack.push(c); if (c[3] >= 0.99) break } } let base = [255, 255, 255]; for (const c of stack.reverse()) base = over(c, base); return base }
  const res = { page: [], narrow: [], cut: [], sideways: [], small: [], contrast: [], under: [] }
  if (document.documentElement.scrollWidth > vw + 1) res.page.push('page is ' + document.documentElement.scrollWidth + ' wide in ' + vw)
  const floats = [...document.querySelectorAll('body *')].filter(e => getComputedStyle(e).position === 'fixed' && seen(e) && e.getBoundingClientRect().width < 140 && e.getBoundingClientRect().height < 140 && e.getBoundingClientRect().bottom > innerHeight - 200 && (e.matches('button,a') || e.querySelector('button,a')))
  for (const e of document.querySelectorAll('body *')) {
    if (e.closest('svg,script,style,noscript,nextjs-portal,[data-phone-cards] > thead,.m-table-cards > table > thead') || !seen(e)) continue
    const r = e.getBoundingClientRect(), s = getComputedStyle(e)
    const own = [...e.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent.trim()).join(' ')
    if (vw < 500 && r.right > vw + 1 && r.left < vw + 400 && own) { const sc = scroller(e); if (sc && (sc.matches('main') || (sc.clientWidth > vw * 0.95 && sc.querySelector('h1')))) res.page.push('page scrolls sideways: ' + name(e) + ' right=' + Math.round(r.right)); else if (sc) { const k = name(sc).slice(0, 60); if (!res.sideways.includes(k)) res.sideways.push(k) } else if (!e.closest('aside,nav,.aria-fab-talk,.aria-fab-brain')) res.page.push('off screen: ' + name(e) + ' right=' + Math.round(r.right)) }
    if (own) {
      const range = document.createRange(); range.selectNodeContents(e); const lines = new Set([...range.getClientRects()].map(q => Math.round(q.top / 4))).size
      if (r.width < 80 && lines >= 3 && own.length > 8) res.narrow.push(name(e) + ' ' + Math.round(r.width) + 'px, ' + lines + ' lines')
      if ((e.scrollWidth > e.clientWidth + 2 && /(hidden|clip)/.test(s.overflowX)) || clipper(e)) { const shown = r.width; if (e.scrollWidth > e.clientWidth + 2 && s.textOverflow === 'ellipsis' && shown >= 80 && shown / e.scrollWidth > 0.45) { /* a deliberate one-line trim that still reads */ } else if (e.scrollWidth > shown + 2 || clipper(e)) res.cut.push(name(e) + ' ' + Math.round(shown) + '/' + e.scrollWidth) }
      const b = bg(e); if (b && own.length > 1 && !e.closest('.aria-fab-talk,.aria-fab-brain,[href="#main-content"]') && s.webkitTextFillColor !== 'rgba(0, 0, 0, 0)' && !e.closest('[disabled],[aria-disabled="true"]')) { const f = over(rgb(s.color), b), a = lum(f), z = lum(b), k = (Math.max(a, z) + 0.05) / (Math.min(a, z) + 0.05), big = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.6 && Number(s.fontWeight) >= 700); if (k < (big ? 3 : 4.5)) res.contrast.push(k.toFixed(2) + ' ' + name(e) + ' ' + s.color + ' on ' + b.map(Math.round).join(',')) }
    }
    if (e.matches('button,a[href],select,input:not([type=hidden]),textarea,[role=button],[role=tab]')) {
      const inline = e.tagName === 'A' && s.display === 'inline', lab = e.closest('label'), h = Math.max(r.height, lab?.getBoundingClientRect().height ?? 0)
      if (vw < 500 && !inline && h < 39.5 && !e.matches('[href="#main-content"],input[type=file]')) res.small.push(name(e) + ' ' + Math.round(r.width) + 'x' + Math.round(h))
      for (const f of floats) if (f !== e && !f.contains(e) && !e.contains(f)) { const q = f.getBoundingClientRect(); if (r.left < q.right && r.right > q.left && r.top < q.bottom && r.bottom > q.top && s.position !== 'fixed') res.under.push(name(e) + ' under ' + name(f)) }
    }
  }
  for (const k in res) res[k] = [...new Set(res[k])]
  res.raw = (document.body.innerText.match(/\b(undefined|NaN|\[object Object\]|Invalid Date|Infinity)\b|\d{4}-\d\d-\d\dT[\d:.]+(?:Z|\+00:00)?/g) ?? []).slice(0, 5)
  return res
}

const ctxFor = async (browser, w) => {
  const c = await browser.newContext({ viewport: { width: w, height: w < 500 ? 832 : 860 }, deviceScaleFactor: w < 500 ? 1.5 : 1, hasTouch: w < 500, isMobile: w < 500, timezoneId: 'Australia/Melbourne', locale: 'en-AU', reducedMotion: 'reduce', serviceWorkers: 'block', bypassCSP: true })
  const s = await (await fetch(FAKE + '/__session')).json()
  await c.addCookies([{ name: 'sb-127-auth-token', value: 'base64-' + Buffer.from(JSON.stringify(s)).toString('base64url'), url: BASE }])
  await c.addInitScript(() => { try { for (const k of ['aria_tour_done', 'aria_tour_completed', 'aria-tour-seen', 'pwa-install-dismissed', 'aria_install_dismissed']) localStorage.setItem(k, '1'); for (let d = -1; d < 2; d++) localStorage.setItem('aria_briefing_dismissed_' + new Date(Date.now() + d * 86400000).toLocaleDateString('en-CA', { timeZone: 'Australia/Melbourne' }), '1') } catch { /* private mode */ } })
  await c.route('**/*', r => { const u = r.request().url(); if (u.startsWith(BASE) || u.startsWith(FAKE) || /^(data|blob):/.test(u)) return mode === 'error' && u.startsWith(BASE + '/api/') && r.request().method() === 'GET' ? r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Could not load this right now"}' }) : r.continue(); return r.abort() })
  return c
}
const slug = r => (r.replace(/^\//, '').replace(/[/?=[\]]+/g, '_') || 'root').slice(0, 80)
async function main() {
  const args = chromiumPack.args.filter(a => !/disable-web-security|single-process|no-zygote/.test(a))
  const exe = await chromiumPack.executablePath(), launch = () => chromium.launch({ executablePath: exe, args, headless: true })
  let browser = await launch(), used = 0
  if (mode !== 'error') await fetch(FAKE + '/__mode', { method: 'POST', body: JSON.stringify({ mode }) })
  const list = argv.filter(a => a !== '--parked').length ? [...argv] : routes(), file = join(out, `report-${mode}.json`), report = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
  for (const w of widths) {
    let ctx = await ctxFor(browser, w)
    const again = new Set()
    for (const r of list) {
      if (resume && report[r + (click ? ' > ' + click : '') + ' @' + w] && !report[r + ' @' + w]?.crash && !again.has(r + w)) continue // --resume: only what is missing
      // A small box runs out of memory after a while, or on the 3D avatar: start clean instead of stopping the walk.
      if (!browser.isConnected() || ++used % 12 === 0) { await browser.close().catch(() => {}); browser = await launch(); ctx = await ctxFor(browser, w) }
      const page = await ctx.newPage(), errs = [], bad = []
      page.on('pageerror', e => errs.push(e.message.slice(0, 200))); page.on('response', x => { if (x.status() >= 400 && x.url().includes('/api/')) bad.push(x.status() + ' ' + x.request().method() + ' ' + x.url().replace(BASE, '').slice(0, 110)) })
      let m
      // One stuck page must not stop the walk.
      const guard = setTimeout(() => { void browser.close().catch(() => {}) }, 240000)
      try {
        for (let n = 0; ; n++) try { await page.goto(BASE + r, { waitUntil: 'domcontentloaded', timeout: 180000 }); break } catch (e) { if (n > 20 || !/REFUSED|RESET|EMPTY|SOCKET|chrome-error/.test(e.message)) throw e; await new Promise(z => setTimeout(z, 4000)) } // the dev server restarts when it is full
        await page.waitForLoadState('networkidle', { timeout: 20000 }).catch(() => {})
        await page.waitForFunction(() => document.body.innerText.trim().length > 60 && !/^\s*Loading/.test(document.querySelector('main')?.innerText ?? ''), null, { timeout: 25000 }).catch(() => errs.push('still blank or loading after 25 s'))
        await page.waitForTimeout(slow)
        for (const c of click.split('|').filter(Boolean)) { await page.getByText(c, { exact: true }).locator('visible=true').first().click({ timeout: 5000 }).catch(e => errs.push('click ' + c + ': ' + e.message.slice(0, 80))); await page.waitForTimeout(1200) }
        m = await page.evaluate(measure)
        // The dashboard scrolls inside <main>, so grow the window to the content for one tall picture.
        const h = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, ...[...document.querySelectorAll('main, main *')].filter(e => /(auto|scroll)/.test(getComputedStyle(e).overflowY)).map(e => e.scrollHeight + e.getBoundingClientRect().top)))
        const name = slug(r) + (click ? '_' + click.replace(/\W+/g, '-') : '') + (mode === 'full' ? '' : '_' + mode)
        await page.screenshot({ path: join(out, `${name}-${w}.png`) })
        if (h > (w < 500 ? 832 : 860) + 20) { await page.setViewportSize({ width: w, height: Math.min(Math.ceil(h) + 40, 5200) }); await page.waitForTimeout(350); await page.screenshot({ path: join(out, `${name}-${w}-tall.png`) }) }
        m.url = page.url().replace(BASE, '')
      } catch (e) { m = { crash: String(e.message).slice(0, 300) } }
      clearTimeout(guard)
      if (m.url?.includes('chrome-error') || (m.crash && !argv.includes('--once') && !again.has(r + w))) { again.add(r + w); if (again.size < 40) list.push(r) }
      report[r + (click ? ' > ' + click : '') + ' @' + w] = { ...m, errs, bad: [...new Set(bad)] }
      writeFileSync(file, JSON.stringify(report, null, 1))
      const n = k => m[k]?.length || 0
      console.log(r, '@' + w, m.crash ? 'CRASH ' + m.crash : `page ${n('page')} narrow ${n('narrow')} cut ${n('cut')} side ${n('sideways')} small ${n('small')} contrast ${n('contrast')} under ${n('under')} raw ${n('raw')}`, errs.length ? 'ERR ' + errs[0] : '', bad.length ? 'API ' + bad.length : '', m.url && m.url !== r ? '-> ' + m.url : '')
      await page.close().catch(() => {})
    }
    await ctx.close().catch(() => {})
  }
  await browser.close()
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
