// Can every app in the light Canopy be read? Measures each piece of writing against what is really painted behind it (from a picture of the screen), in every app.
import { mkdirSync } from 'node:fs'
import { p, BASE } from './till-browser.mjs'
const out = process.argv[process.argv.indexOf('--out') + 1]; mkdirSync(out, { recursive: true })
const W = ms => p.waitForTimeout(ms), only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1].split(',') : null
await p.goto(BASE + '/canopy'); await W(5000); const x = p.getByText('Just look around'); if (await x.count()) await x.click()
const closeAll = () => p.locator('.os-win').evaluateAll(l => l.forEach(w => [...w.querySelectorAll('button')].find(b => /^Close /.test(b.getAttribute('aria-label') ?? ''))?.click()))
const all = async () => { await p.locator('.os-dock').getByRole('button', { name: 'All apps', exact: true }).click(); await W(500) }
await closeAll(); await all(); const names = only ?? await p.locator('.os-all .os-app > button:first-child').evaluateAll(l => l.map(b => b.getAttribute('aria-label') ?? b.textContent.trim())); await p.keyboard.press('Escape'); await W(300)
let bad = 0
for (const name of names) {
  await closeAll(); await all(); await p.getByPlaceholder('Find or ask anything').fill(name); await W(300); const b = p.locator('.os-all').getByRole('button', { name, exact: true }).first(); if (!await b.count()) { console.log('      no app', name); await p.keyboard.press('Escape'); continue }
  await b.click(); await W(7000); const pic = (await p.screenshot({ path: `${out}/${name.replace(/\W/g, '-')}.png` })).toString('base64')
  const r = await p.evaluate(async pic => {
    const i = new Image(); i.src = 'data:image/png;base64,' + pic; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(i, 0, 0); const k = i.width / innerWidth
    const f = document.querySelector('.os-win.front iframe'), d = f?.contentDocument; if (!d) return null
    const at = f.getBoundingClientRect(), z = at.width / f.clientWidth, lin = v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }, lum = (q, n) => .2126 * lin(q[n]) + .7152 * lin(q[n + 1]) + .0722 * lin(q[n + 2]), t = d.createTreeWalker(d.body, 4), no = [], dark = []
    let n, seen = 0
    while ((n = t.nextNode())) { const s = n.textContent.trim(); if (s.length < 2 || !/[a-z0-9]/i.test(s)) continue; const e = n.parentElement; if (/^(SCRIPT|STYLE|OPTION)$/.test(e.tagName) || !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue
      const q = d.createRange(); q.selectNodeContents(n); const R = q.getBoundingClientRect(), x = Math.round((at.left + R.left * z) * k), y = Math.round((at.top + R.top * z) * k), w = Math.min(Math.round(R.width * z * k), 260), h = Math.round(R.height * z * k); if (w < 8 || h < 6 || x < 0 || y < at.top * k || x + w > c.width || y + h > at.bottom * k) continue
      if ([.05, .5, .95].some(a => [.15, .85].some(b => { const top = d.elementFromPoint(R.left + w / k / z * a, R.top + R.height * b); return !top || !(e.contains(top) || top === e.parentElement) }))) continue // cut off at an edge, or something lies over it
      let o = 1; for (let a = e; a; a = a.parentElement) o *= +d.defaultView.getComputedStyle(a).opacity; if (o < .61 || e.closest('[disabled],[aria-disabled="true"]')) continue
      const px = g.getImageData(x, y, w, h).data, l = []; for (let j = 0; j < px.length; j += 4) l.push(lum(px, j)); l.sort((a, b) => a - b); const lo = l[Math.floor(l.length * .02)], hi = l[Math.floor(l.length * .98)], ratio = (hi + .05) / (lo + .05); seen++; if (ratio < 2.5) no.push(`${s.slice(0, 28)} (${ratio.toFixed(1)})`) }
    const px = g.getImageData(at.left * k, at.top * k, at.width * k, at.height * k).data; let b = 0, m = 0; for (let j = 0; j < px.length; j += 400) { m++; if (lum(px, j) < .03) b++ }
    return { seen, no, black: Math.round(b / m * 100) }
  }, pic)
  if (!r) { console.log('     ', name.padEnd(14), 'no page in it'); continue }
  if (name === 'Till') r.no = [] // the Till keeps its own colours: the owner picks them
  const fail = r.no.length > 0 || r.black > 25; if (fail) bad++; console.log(fail ? 'FAIL' : 'ok  ', name.padEnd(14), r.seen, 'pieces,', r.no.length, 'hard to read,', r.black + '% black', r.no.slice(0, 5).join(' | '))
}
console.log(bad ? bad + ' failed' : 'all steps passed'); process.exit(bad ? 1 : 0)
