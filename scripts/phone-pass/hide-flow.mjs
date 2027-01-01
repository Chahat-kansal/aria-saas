// M29 — no phone number or email reaches the AI company, and the answer still shows the real one.   node scripts/phone-pass/hide-flow.mjs --out <dir>
// start.sh must be running with AI_STUB=1 and ANTHROPIC_API_KEY=stub. fake-sms.cjs answers for api.anthropic.com and writes what it was sent to /tmp/ai.log.
import fs from 'node:fs'
import { p, FAKE, BASE, step, rows, is, finish } from './till-browser.mjs'
const biz = (await rows('staff_members', '&limit=1'))[0].business_id, PHONE = '0412 345 678', MAIL = 'sam.hide@example.com'
// The pretend shop comes with a day's AI spending already on it, which rightly stops Ask.
for (const t of ['aria_daily_spend', 'aria_monthly_spend', 'instore_kiosk_configs']) await fetch(FAKE + '/rest/v1/' + t + '?business_id=not.is.null', { method: 'DELETE', headers: { apikey: 'stub', authorization: 'Bearer stub' } })
{ const r = await fetch(FAKE + '/rest/v1/instore_kiosk_configs', { method: 'POST', headers: { apikey: 'stub', authorization: 'Bearer stub', 'content-type': 'application/json' }, body: JSON.stringify({ business_id: biz, enabled: true }) }); if (!r.ok) console.log(await r.text()) }
const sent = () => (fs.existsSync('/tmp/ai.log') ? fs.readFileSync('/tmp/ai.log', 'utf8') : '')
const ask = async (path, body) => { fs.rmSync('/tmp/ai.log', { force: true }); const r = await p.request.post(BASE + path, { data: body, timeout: 90000 }); return { status: r.status(), text: await r.text() } }
const check = (r, name) => { const s = sent(); console.log(name, r.status, 'requests', s.trim().split('\n').filter(Boolean).length, '|', r.text.replace(/\s+/g, ' ').slice(-260)); is('an AI request was made', s.length > 0, true); is('the real number or email was sent', s.includes('345 678') || s.includes('sam.hide'), false) ; is('a stand-in was sent', /\[phone#\d/.test(s), true); is('a stand-in was shown', /\[(phone|email)#/.test(r.text), false) }
await step('Ask Aria', async () => { const r = await ask('/api/aria/ask', { message: `Write a text to Sam on ${PHONE} and an email to ${MAIL} about the catering order`, business_id: biz }); check(r, 'ask'); is('the real number is in the answer', r.text.includes(PHONE), true) })
await step('the in-store chat, streamed', async () => {
  await p.context().addCookies([{ name: 'ariakiosk_' + biz, value: '1', url: BASE }])
  const r = await ask('/api/public/instore/chat', { business_id: biz, message: `Can you ring me on ${PHONE} or ${MAIL}?`, messages: [] }); check(r, 'kiosk')
  const said = [...r.text.matchAll(/^data: (\{.*\})$/gm)].map(m => { const d = JSON.parse(m[1]); return d.text ?? d.token ?? d.delta ?? d.content ?? '' }).join(''); is('the real number is in the stream: ' + said, said.includes(PHONE), true)
})
await finish()
