#!/usr/bin/env node
// Keeps the Google fonts of this app in the repository, so a build does not ask Google for them. On 3 Jan 2027 two of three builds stopped because
// Google's answer, on and off, named a file without an ending. Run this again after adding or changing a font: node scripts/fonts/refresh.cjs
const fs = require('node:fs'), path = require('node:path'), { createHash } = require('node:crypto')
const ROOT = path.join(__dirname, '../..'), base = path.join(path.dirname(require.resolve('next/package.json')), 'dist/compiled/@next/font/dist/google/')
const { validateGoogleFontFunctionCall } = require(base + 'validate-google-font-function-call.js'), { getFontAxes } = require(base + 'get-font-axes.js'), { getGoogleFontsUrl } = require(base + 'get-google-fonts-url.js')

/** Every font call in the app, as the address Next asks for. The options are plain values: Next itself requires that. */
function urls() {
  const out = [], walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name) ? [path.join(d, e.name)] : [])
  for (const f of walk(path.join(ROOT, 'src'))) {
    const s = fs.readFileSync(f, 'utf8'), m = /import\s*\{([^}]+)\}\s*from\s*['"]next\/font\/google['"]/.exec(s); if (!m) continue
    for (const name of m[1].split(',').map(x => x.trim()).filter(Boolean)) {
      const call = new RegExp('\\b' + name + '\\((\\{[\\s\\S]*?\\n?\\})\\)').exec(s); if (!call) throw new Error(f + ': ' + name + ' is imported and not called')
      const v = validateGoogleFontFunctionCall(name, new Function('return ' + call[1])())
      out.push(getGoogleFontsUrl(v.fontFamily, getFontAxes(v.fontFamily, v.weights, v.styles, v.selectedVariableAxes), v.display))
    }
  }
  return [...new Set(out)]
}
module.exports = { urls }
if (require.main === module) (async () => {
  const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/104.0.0.0 Safari/537.36', css = {}, keep = new Set()
  const { fetchCSSFromGoogleFonts } = require(base + 'fetch-css-from-google-fonts.js'), { fetchFontFile } = require(base + 'fetch-font-file.js')
  for (const u of urls()) {
    let text = await fetchCSSFromGoogleFonts(u, u, false)
    for (const file of new Set([...text.matchAll(/url\(([^)]+)\)/g)].map(x => x[1]))) {
      if (!/^https:\/\/fonts\.gstatic\.com\/.+\.woff2$/.test(file)) throw new Error('Google answered oddly, try again: ' + file)
      const bytes = await fetchFontFile(file, false); if (bytes.subarray(0, 4).toString() !== 'wOF2') throw new Error('not a font: ' + file)
      const name = createHash('sha256').update(bytes).digest('hex').slice(0, 16) + '.woff2'
      fs.writeFileSync(path.join(__dirname, name), bytes); keep.add(name); text = text.split(file).join('FONTS/' + name)
    }
    css[u] = text
  }
  for (const f of fs.readdirSync(__dirname)) if (f.endsWith('.woff2') && !keep.has(f)) fs.rmSync(path.join(__dirname, f))
  fs.writeFileSync(path.join(__dirname, 'css.json'), JSON.stringify(css, null, 1) + '\n'); console.log(Object.keys(css), keep.size + ' files')
})().catch(e => { console.error(e.message); process.exit(1) })
