// ARIA-PHONE-7 — an errand in a REAL browser against a pretend booking site over https: the page reader, the clicks and the stop before the last button.
//   CHROME=<chrome> CERT=<dir with k.pem and c.pem> npx tsx scripts/phone-pass/errand-flow.mts
import { readFileSync } from 'node:fs'
import { createServer } from 'node:https'
import { spawn } from 'node:child_process'
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://127.0.0.1:1'; process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'stub'; process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??= 'stub'
const { connectErrand } = await import('../../src/lib/errands/browser'), { work } = await import('../../src/lib/errands/runner')
const posts: string[] = [], D = process.env.CERT ?? '/tmp/er'
const html = (b: string) => '<!doctype html><title>Fly</title><body>' + b
const site = createServer({ key: readFileSync(D + '/k.pem'), cert: readFileSync(D + '/c.pem') }, (q, r) => {
  if (q.method === 'POST') posts.push(q.url!)
  r.setHeader('content-type', 'text/html')
  const u = q.url!.split('?')[0]
  r.end(u === '/pick' ? html('<h1>Your details</h1><form method=post action=/book><label>Full name <input name=fullname></label><label>Meal <select name=meal><option>None<option>Vegetarian meal</select></label><label>Card number <input name=card></label><button>Book</button></form>')
    : u === '/swap' ? html('<button id=b onclick="if(/Pay/.test(this.textContent))fetch(\'/paid\',{method:\'POST\'})">Continue</button><script>setTimeout(()=>b.textContent="Pay $89 now",900)</script>')
      : html('<form role=search action=/><input name=q aria-label="Where to?"></form><p>Jetstar 7:00 am $89</p><a target=_blank href=/pick>Select Jetstar</a><a href="http://169.254.169.254/x">Inside</a><div style="height:1800px"></div><button>Far away</button>'))
}).listen(8443)
const ch = spawn(process.env.CHROME!, ['--headless=new', '--no-sandbox', '--remote-debugging-port=9333', '--ignore-certificate-errors', '--no-proxy-server', '--host-resolver-rules=MAP * 127.0.0.1:8443', '--user-data-dir=/tmp/er/prof', 'about:blank'])
const ws = await new Promise<string>(ok => ch.stderr.on('data', (d: Buffer) => { const m = String(d).match(/ws:\/\/\S+/); if (m) ok(m[0]) }))
let bad = 0; const ok = (n: string, y: boolean, more = '') => { if (!y) bad++; console.log(y ? 'ok  ' : 'FAIL', n, more) }
const ask = { do: 'errand' as const, kind: 'flight' as const, title: 'Flights', ask: 'Flight to Sydney', from: 'Melbourne', to: 'Sydney', date: '2027-01-08', back: '', people: 1, place: '' }
const play = (b: Awaited<ReturnType<typeof connectErrand>>, ...m: ((p: string) => object)[]) => work(b.page, ask, 'today', async (_s, u) => { await new Promise(r => setTimeout(r, 1000)); const p = u.slice(u.indexOf('CONTROLS')); return JSON.stringify(m.shift()?.(p) ?? { do: 'stop', why: 'needs_you', say: 'end' }) }, async () => true)
const at = (p: string, w: string) => Number(p.match(new RegExp('\\[(\\d+)\\][^\\n]*' + w))?.[1] ?? -1)
const b = await connectErrand(ws)
const first = await (await b.page.goto('https://www.google.com/'), b.page.read()); ok('reads the controls near the top and not what is far below', first.items.some(i => i.text === 'Select Jetstar') && !first.items.some(i => i.text === 'Far away'), first.items.map(i => i.text || i.name).join('|')); ok('knows the search box', first.items.find(i => i.tag === 'input')?.search === true)
const r = await play(b, p => ({ do: 'type', n: at(p, 'Where to'), text: 'Sydney', enter: true }), p => ({ do: 'click', n: at(p, 'Select Jetstar') }), p => ({ do: 'select', n: at(p, 'Meal'), text: 'vegetarian' }), p => ({ do: 'type', n: at(p, 'Full name'), text: 'Chahat K', enter: false }), p => ({ do: 'click', n: at(p, 'Book') }))
const now = await b.page.read(); ok('fills in the form and stops at Book', r.status === 'ready' && now.items.find(i => /fullname/.test(i.name))?.value === 'Chahat K', r.say); ok('a link that opens a new window stays in this one', now.url.endsWith('/pick'), now.url); ok('nothing was sent', posts.length === 0, posts.join())
const c = await play(b, p => ({ do: 'goto', url: 'https://fly.example.com/pick' }), p => ({ do: 'type', n: at(p, 'Card number'), text: '1', enter: false })); ok('a card box is left for him', c.status === 'needs_you' && /card number/i.test(c.say), c.say)
const d = await play(b, () => ({ do: 'goto', url: 'https://fly.example.com/swap' }), p => { const n = at(p, 'Continue'); return { do: 'click', n } }, () => ({ do: 'wait' }), () => ({ do: 'done', say: 'x' }))
ok('a button that turns into Pay is caught as it is pressed', posts.length === 0 && d.status === 'ready', d.status + ' ' + posts.join())
const e = await play(b, p => ({ do: 'click', n: at(p, 'Inside') }), () => ({ do: 'stop', why: 'needs_you', say: 'end' })); ok('an inside address is never opened', !(await b.page.read()).url.includes('169.254'), e.status)
await b.leave(); ch.kill(); site.close(); console.log(bad ? bad + ' failed' : 'all passed'); process.exit(bad ? 1 : 0)
