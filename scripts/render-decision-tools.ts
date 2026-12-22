// SIM-1 P4 — draw decision tools in a real Chromium at phone widths and measure them.
//   npx tsx scripts/render-decision-tools.ts <out-dir> [spec-id …]
// Uses the hand-written specs in src/lib/aria/evals/ask/sim-specs.ts: no database, no model, no network.
// The tool runs as the owner sees it: sandboxed iframe, scripts only, opaque origin, no-network CSP.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import chromiumPack from '@sparticuz/chromium'
import { chromium } from 'playwright-core'
import { buildFixtureTool } from '../src/lib/artifacts/mini-app/eval-compute'
import { SIM_SPECS } from '../src/lib/aria/evals/ask/sim-specs'
import { lockPreviewHtml } from '../src/lib/artifacts/preview'

async function main() {
  const [out, ...only] = process.argv.slice(2)
  if (!out) throw new Error('usage: render-decision-tools.ts <out-dir> [spec-id …]')
  mkdirSync(out, { recursive: true })
  // The pack's own args switch web security off, which would hide an isolation fault.
  const args = chromiumPack.args.filter(a => !/disable-web-security|disable-site-isolation|allow-running-insecure|single-process|no-zygote/.test(a))
  const browser = await chromium.launch({ executablePath: await chromiumPack.executablePath(), args, headless: true })
  let bad = 0
  for (const s of SIM_SPECS.filter(x => !only.length || only.includes(x.id))) {
    const t = await buildFixtureTool(s)
    if (!t.html) { console.log('FAIL', s.id, 'no page:', t.note); bad++; continue }
    writeFileSync(join(out, s.id + '.html'), t.html)
    if (t.xlsx) writeFileSync(join(out, s.id + '.xlsx'), t.xlsx)
    for (const width of [375, 412]) {
      const page = await browser.newPage({ viewport: { width, height: 812 }, deviceScaleFactor: 2, hasTouch: true })
      const errors: string[] = []
      page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
      const requests: string[] = []; page.on('request', r => { if (/^https?:/.test(r.url())) requests.push(r.url()) })
      await page.setContent('<!DOCTYPE html><body style="margin:0"><iframe id="t" sandbox="allow-scripts" style="border:0;width:100%;height:812px;display:block"></iframe></body>')
      await page.evaluate(h => { (document.getElementById('t') as HTMLIFrameElement).srcdoc = h }, lockPreviewHtml(t.html, true))
      await page.waitForTimeout(500)
      const frame = page.frames()[1]!
      const measure = () => frame.evaluate(() => {
        const de = document.documentElement, over: string[] = [], small: string[] = []
        document.querySelectorAll<HTMLElement>('#app *').forEach(e => {
          if (e.closest('svg')) return
          const r = e.getBoundingClientRect(); if (!r.width || !r.height) return
          const name = e.tagName.toLowerCase() + '.' + e.className + ' "' + (e.textContent ?? '').slice(0, 30) + '"'
          if (r.right > de.clientWidth + 0.5 || r.left < -0.5) over.push(name + ' right=' + Math.round(r.right))
          else if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' && e.tagName !== 'INPUT') over.push(name + ' text ' + e.scrollWidth + '>' + e.clientWidth)
          if (/^(BUTTON|SELECT)$/.test(e.tagName) || (e.tagName === 'INPUT' && (e as HTMLInputElement).type !== 'checkbox')) if (r.height < 43.5) small.push(name + ' h=' + Math.round(r.height))
        })
        return { sw: de.scrollWidth, cw: de.clientWidth, h: de.scrollHeight, over: [...new Set(over)].slice(0, 6), small: [...new Set(small)].slice(0, 6), answer: document.querySelector('.va')?.textContent, say: document.querySelector('.vsay')?.textContent, raw: /undefined|NaN|Infinity|\{\{|\[object/.test(document.body.innerText) }
      })
      const report = async (name: string) => {
        const m = await measure(); const ok = m.sw <= m.cw && !m.over.length && !m.small.length && !m.raw && !errors.length && !requests.length
        if (!ok) bad++
        console.log(ok ? 'ok  ' : 'FAIL', s.id, width, name, 'scroll', m.sw + '/' + m.cw, '|', m.answer, '|', m.say, ok ? '' : JSON.stringify({ over: m.over, small: m.small, raw: m.raw, errors, requests }))
        await page.locator('#t').evaluate((e, h) => { (e as HTMLElement).style.height = h + 'px' }, m.h)
        await page.waitForTimeout(150)
        await page.screenshot({ path: join(out, s.id + '-' + width + '-' + name + '.png'), fullPage: true })
        await page.locator('#t').evaluate(e => { (e as HTMLElement).style.height = '812px' })
      }
      await report('open')
      // Fill every blank the way an owner would, then move the first slider and tap the last preset.
      await frame.evaluate(() => { document.querySelectorAll<HTMLElement>('.din.needs').forEach(d => { const n = d.querySelector<HTMLInputElement>('input[type=number]'), r = d.querySelector<HTMLInputElement>('input[type=range]'); if (n && r && n.value === '') { n.value = String(Math.round((Number(r.min) + (Number(r.max) - Number(r.min)) * 0.3) * 100) / 100); n.dispatchEvent(new Event('input', { bubbles: true })) } }) })
      await page.waitForTimeout(250)
      await report('filled')
      const before = await frame.evaluate(() => document.querySelector('.vbar')?.textContent)
      await frame.evaluate(() => { const r = document.querySelector<HTMLInputElement>('input[type=range]')!; r.value = r.max; r.dispatchEvent(new Event('input', { bubbles: true })); (Array.from(document.querySelectorAll('.chip')).pop() as HTMLElement | undefined)?.click() })
      await page.waitForTimeout(250)
      const after = await frame.evaluate(() => document.querySelector('.vbar')?.textContent)
      console.log('     moved:', before, '=>', after)
      await report('moved')
      await page.close()
    }
  }
  await browser.close()
  console.log(bad ? bad + ' problem(s)' : 'all clear')
  process.exit(bad ? 1 : 0)
}
void main()
