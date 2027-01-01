// CI-REDIS-1 — GitHub's test builds do not ask Google for fonts. Vercel's builds still do.
//
// Three of nine CI builds on 1 Jan 2027 died here: a stalled download, and twice a font link with no file
// extension, which next/font 14.2 cannot read. Tests do not check typefaces, so nothing is lost.
//
// next/font reads this through NEXT_FONT_GOOGLE_MOCKED_RESPONSES (set in smoke.yml and e2e.yml) and looks up
// each request by its URL. Answering any URL, rather than listing them, means a new font needs no change here.
const path = require('node:path')

const FILE = path.join(path.dirname(require.resolve('next/package.json')), 'dist/compiled/@vercel/og/noto-sans-v27-latin-regular.ttf')

module.exports = new Proxy({}, {
  get(_, url) {
    if (typeof url !== 'string' || !url.startsWith('https://fonts.googleapis.com/')) return undefined
    const family = new URL(url).searchParams.get('family').split(':')[0]
    return `/* latin */\n@font-face {\n  font-family: '${family}';\n  font-style: normal;\n  font-weight: 100 900;\n  font-display: swap;\n  src: url(${FILE}) format('truetype');\n}\n`
  },
})
