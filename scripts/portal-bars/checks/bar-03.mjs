// Bar 3 — a failed load never looks like "nothing" and never loses data; a save with no answer gives the button back within 12 seconds and keeps the words.
import { addDays, found, go, has, NotBuilt, page, PAGES, phone, reload, saidNo, seek, sel, settle, text } from '../lib.mjs'

const NOTHING = /\bno (leave|messages|shifts|hours|requests|pay ?slips|certificates|papers|recipes|courses|training|goals|check-?ins|notices)\b[^.]{0,30}(yet|here|right now)?\.?|nothing (yet|here|rostered|to)|0\.0 ?h|\b0h\b|none right now/i
export default async function (t) {
  const { db, key, me, mine } = t, w = await phone(t), p = w.p, api = u => { const x = new URL(u); return x.pathname.startsWith('/api/staff') ? x.pathname : null }
  for (const d of [1, 3]) await db.put('staff_availability', { business_id: me.business_id, staff_member_id: me.id, day_of_week: d, specific_date: null, unavailable_from: null, unavailable_until: null, is_recurring: true, reason: 'Study', status: 'approved', created_at: new Date().toISOString() }).catch(() => db.put('staff_availability', { business_id: me.business_id, staff_member_id: me.id, day_of_week: d, specific_date: null, unavailable_from: null, unavailable_until: null, is_recurring: true, reason: 'Study', created_at: new Date().toISOString() }))
  const tables = ['staff_availability', 'staff_leave', 'pos_timesheets', 'staff_documents', 'shift_swaps'], stamp = async () => JSON.stringify(await Promise.all(tables.map(async x => (await mine(x)).map(({ updated_at: _u, ...r }) => r))))
  await go(w, PAGES.home); const before = await stamp()
  await t.sabotage('the "could not load" words are hidden on the Leave page', () => p.addInitScript(() => { if (location.pathname.endsWith('/leave')) new MutationObserver(() => document.querySelectorAll('[data-testid="load-failed"],[role="alert"]').forEach(e => e.remove())).observe(document, { childList: true, subtree: true }) }))
  // ── every read of every page, one at a time, answering a server fault ──
  const LANE = { home: 'shifts', schedule: 'shifts', availability: 'shifts', leave: 'leave', hours: 'leave', payslips: 'leave' }, bad = [], good = []; let reads = 0, reloaded = false
  for (const [name, path] of Object.entries(PAGES)) {
    const seen = new Set(), note = r => { const a = r.method() === 'GET' && api(r.url()); if (a && !a.endsWith('/portal/session')) seen.add(a) } // that one asks in the background whether this phone may stay signed in: it is not on the page
    p.on('request', note); await go(w, path, 500); p.off('request', note)
    const home = await p.evaluate(() => location.pathname); if (home !== path) { good.push(name); continue } // it only sends you to another page, which is judged there
    if (!reloaded) { await reload(t, w, 300); reloaded = true }
    const wrong = []
    for (const a of seen) {
      reads++; const f = r => (r.request().method() === 'GET' && new URL(r.request().url()).pathname === a ? r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"database is down"}' }) : r.fallback())
      await p.evaluate(() => { try { sessionStorage.clear() } catch { /* */ } }); await p.route('**/api/staff/**', f); await go(w, path, 500) // a phone with nothing kept from before
      const box = seek(p, 'load-failed'), n = await box.count(), words = n ? await text(box.first()) : '', short = a.replace('/api/staff/', '').replace('portal/', '')
      if (!n) wrong.push(`${short}: ${NOTHING.exec(await page(p))?.[0] ? `says "${NOTHING.exec(await page(p))[0].slice(0, 40)}"` : 'says nothing about it'}`)
      else if (!/could not/i.test(words) || !/load/i.test(words) || !(await seek(p, 'try-again').count())) wrong.push(`${short}: "${words.slice(0, 50)}" (needs "could not … load" and Try again)`)
      // A press on any Save that works while the page has not got its data.
      // Availability has two parts read apart; saving the part that did load is right, so Save is pressed there only when the days themselves failed.
      if (name !== 'availability' || a.endsWith('/availability')) for (const b of await p.getByRole('button', { name: /^save\b(?!d)/i }).all()) if (await b.isVisible() && await b.isEnabled()) { await b.click({ timeout: 2000 }).catch(() => {}); await p.waitForTimeout(1200) }
      // A page may have two parts that failed, each with its own Try again.
      if (n && !wrong.length) { await p.unroute('**/api/staff/**', f); for (let k = 0; k < 4 && (await seek(p, 'try-again').count()); k++) { await seek(p, 'try-again').first().click({ timeout: 3000 }).catch(() => {}); await settle(p, 700) } if (await seek(p, 'load-failed').count()) wrong.push(`${short}: Try again did not bring it back`) } else await p.unroute('**/api/staff/**', f)
    }
    if (wrong.length) bad.push(`${name}, ${LANE[name] ?? 'look'} lane (${wrong.join('; ')})`); else good.push(name)
  }
  const after = await stamp()
  t.shown('each page says when a read failed and offers Try again', good.length === 20, `${good.length} of 20 pages, ${reads} reads failed one at a time${bad.length ? `. Not: ${bad.join(', ')}` : ''}`, '20 of 20')
  t.stored('no stored row of mine changed while the reads were failing', before === after, before === after ? 'as they were' : `changed: ${tables.filter((_, i) => JSON.stringify(JSON.parse(before)[i]) !== JSON.stringify(JSON.parse(after)[i])).join(', ')}`, 'none')

  // ── saves that never get an answer ──
  const day = addDays(key.today, 60), hang = () => {}
  const SAVES = {
    leave: async () => { await go(w, PAGES.leave); await (await found(p, 'leave-ask')).click(); await (await found(p, 'leave-from')).fill(day); await seek(p, 'leave-to').first().fill(day); await p.waitForTimeout(1200); return { b: (await found(p, 'leave-send')), kept: async () => (await seek(p, 'leave-from').first().inputValue()) === day } },
    availability: async () => { await go(w, PAGES.availability); await (await found(p, 'avail-add-date')).click(); await (await found(p, 'avail-date')).fill(day); return { b: (await found(p, 'avail-date-save')), kept: async () => (await seek(p, 'avail-date').first().inputValue()) === day } },
    details: async () => { await go(w, PAGES.details); await (await found(p, 'my-mobile')).fill('0400 111 222'); return { b: (await found(p, 'details-save')), kept: async () => /111/.test(await seek(p, 'my-mobile').first().inputValue()) } },
    handover: async () => { await go(w, PAGES.home); await p.getByRole('button', { name: 'Leave a note for the next shift' }).click(); const x = p.getByLabel('Handover for the next shift'); await x.fill('Two cartons of milk left'); return { b: p.getByRole('button', { name: /^(send|save|leave)/i }).last(), kept: async () => /cartons/.test(await x.inputValue()) } },
  }
  const stuck = [], fine = []; let missing = null
  for (const [n, f] of Object.entries(SAVES)) {
    let s; try { s = await f() } catch (e) { if (e instanceof NotBuilt) { missing ??= e; stuck.push(`${n}: ${e.testid} not there`); continue } stuck.push(`${n}: ${e.message.split('\n')[0].slice(0, 80)}`); continue }
    const cut = r => (r.request().method() === 'GET' ? r.fallback() : hang()); await p.route('**/api/staff/**', cut)
    await s.b.click(); const at = Date.now(); let said = false; while (Date.now() - at < 12500) { said = !!(await saidNo(p)) && await s.b.isEnabled().catch(() => false); if (said) break; await p.waitForTimeout(300) }
    if (!said) stuck.push(`${n}: no words and a working button within 12 s`); else if (!(await s.kept().catch(() => false))) stuck.push(`${n}: what was typed is gone`); else fine.push(n)
    await p.unroute('**/api/staff/**', cut)
  }
  t.shown('with no answer to a save, the button comes back within 12 seconds and the words are kept', !stuck.length, stuck.length ? stuck.join('; ') : fine.join(', '), Object.keys(SAVES).join(', '))
  t.measured(`${good.length} of 20 pages say a read failed (${reads} reads tried); ${fine.length} of ${Object.keys(SAVES).length} saves survive lost signal; rows ${before === after ? 'kept' : 'CHANGED'}`)
}
