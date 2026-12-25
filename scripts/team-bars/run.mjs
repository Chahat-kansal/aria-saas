// TEAM-7 — the scoreboard: the 30 bars in bars.mjs, each measured on the 35-person pretend shop, at laptop and phone size.
//   SHOP=big bash scripts/phone-pass/start.sh                      (the real app against the pretend database; never a real one)
//   node scripts/team-bars/run.mjs [--bar N] [--size laptop|phone] [--break] [--save <file>] [--md docs/aria/TEAM-SCOREBOARD.md] [--shots <dir>] [--base …] [--fake …]
//
// A bar with no file in scripts/team-bars/checks/ is NOT WRITTEN, and that counts as red.
// A check that looks for a name from CONTRACT.md that is not on the screen is RED with "not built: <name> not found".
// What the runner holds every check to, whatever the check itself says:
//   1. The pretend database is put back to the seed, and there must be 35 active staff, before the check starts.
//   2. A check must judge stored data at least once AND words on the screen after a reload at least once. `shown` refuses to run before `reload`.
//   3. A pass condition of the bar that the check does not cover counts as red (`todo`): a bar cannot go green on half its conditions.
//   4. Every check runs a second time with one thing deliberately broken (`sabotage`). That run must turn red at least one thing the clean run
//      had green. A check that stays the same when broken is itself reported as CHECK BROKEN, which is red.
// --break prints the broken run in full. Exit code: 0 only if every bar asked for is green.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { browser, database, NotBuilt, SIZES } from './lib.mjs'

// --suite portal-bars: the same runner over the bars, checks and board of scripts/portal-bars (TEAM-8). Nothing set = the 30 Team bars.
const SUITE = process.argv.includes('--suite') ? process.argv[process.argv.indexOf('--suite') + 1] : 'team-bars'
const { BARS, SHOP, TITLE = 'Team scoreboard', BOARD = 'docs/aria/TEAM-SCOREBOARD.md', before = null } = await import(new URL(`../${SUITE}/bars.mjs`, import.meta.url).href)
const opt = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1] }, has = k => process.argv.includes('--' + k)
const BASE = opt('base', 'http://127.0.0.1:3199'), FAKE = opt('fake', 'http://127.0.0.1:54399'), only = opt('bar', ''), onlySize = opt('size', ''), md = opt('md', ''), shots = opt('shots', '')
const here = p => fileURLToPath(new URL(p, import.meta.url)), db = database(FAKE)
if (onlySize && !SIZES[onlySize]) { console.log('--size is laptop or phone'); process.exit(2) }
if (shots) mkdirSync(shots, { recursive: true })

class Stop extends Error {}
// A browser call still in the air when its page closes must not end the whole scoreboard.
process.on('unhandledRejection', e => console.log('    (ignored after a page closed: ' + String(e?.message ?? e).split('\n')[0].slice(0, 120) + ')'))
/** One run of one check at one size. Returns what it judged; never throws. */
async function runOnce(bar, size, file, broken) {
  const out = { asserts: [], todos: [], notes: [], measured: '', sabotaged: null, crashed: null, could_not_start: null, not_built: null }
  try {
    await db.reset()
    const key = await db.shop()
    if (key.shop !== 'big') throw new Stop('the harness is running the small cafe, not the 35-person shop (start it with SHOP=big)')
    const staff = await db.rows('staff_members', '&status=eq.active')
    if (staff.length !== SHOP.people) throw new Stop(`${staff.length} active staff at the start, not ${SHOP.people}`)
    const session = await db.session(), opened = []
    const extra = before ? await before({ db, key, staff, BASE, FAKE, session }) : {}
    let reloaded = false
    const add = (kind, name, ok, got, want) => { out.asserts.push({ kind, name, ok: !!ok, got: got === undefined ? '' : String(got), want: want === undefined ? '' : String(want) }); return !!ok }
    const t = {
      bar, size, viewport: SIZES[size], key, staff, db, BASE, FAKE, broken, session, opened, ...extra,
      open: async (as = size) => { const w = await browser(BASE, FAKE, as, session); w.errors = []; w.p.on('pageerror', e => w.errors.push(String(e?.message ?? e).split('\n')[0].slice(0, 220))); opened.push(w); return w },
      /** Judged from the pretend database. */
      stored: (name, ok, got, want) => add('stored', name, ok, got, want),
      /** A fresh load of the page, so what is judged next is what was really saved and really drawn. */
      reload: async (w, ready) => { await w.p.reload({ waitUntil: 'domcontentloaded', timeout: 240000 }); if (ready) try { await ready() } catch (e) { throw e instanceof NotBuilt ? new Error(`after a reload the page did not come back: ${e.testid} was there before and is not now`) : e }; reloaded = true },
      /** Judged from the words on the screen. Only after a reload. */
      shown: (name, ok, got, want) => { if (!reloaded) throw new Error(`"${name}" was judged from the screen before any reload`); return add('shown', name, ok, got, want) },
      /** A pass condition of this bar that this check does not cover yet. Red. */
      todo: condition => out.todos.push(condition),
      note: words => out.notes.push(words),
      measured: words => { out.measured = words },
      /** The one deliberate break. Runs only in the broken run; the words say what was broken. */
      sabotage: async (words, f) => { if (!broken) return false; out.sabotaged = words; await f(); return true },
      shot: async (w, name) => { if (shots) await w.p.screenshot({ path: `${shots}/bar-${String(bar.id).padStart(2, '0')}-${size}-${broken ? 'broken-' : ''}${name}.png` }).catch(() => {}) },
    }
    try { await (await import(pathToFileURL(file).href)).default(t) } catch (e) {
      // Whatever stopped the check: what the screen showed at that moment, and any error the page itself threw. Kept as a picture and in words.
      for (const w of opened) { await t.shot(w, 'stopped'); const words = (await w.p.evaluate(() => (document.querySelector('main') ?? document.body).innerText).catch(() => '')).replace(/\s+/g, ' ').trim(); out.notes.push(`When it stopped, ${w.p.url().replace(BASE, '')} showed: "${words.slice(0, 220)}"${w.errors.length ? `. Page errors: ${[...new Set(w.errors)].slice(0, 3).join(' | ')}` : ''}`) }
      throw e
    } finally { for (const w of opened) await w.close() }
  } catch (e) {
    if (e instanceof Stop) out.could_not_start = e.message; else if (e instanceof NotBuilt) out.not_built = e.message; else out.crashed = String(e?.message ?? e).split('\n')[0].slice(0, 300)
  }
  return out
}

const failedNames = r => new Set(r.asserts.filter(a => !a.ok).map(a => a.name))
/** The verdict for one bar at one size: the clean run, then the broken run, then the rules above. */
async function judge(bar, size, file) {
  const clean = await runOnce(bar, size, file, false)
  const why = []
  if (clean.could_not_start) why.push('could not start: ' + clean.could_not_start)
  if (clean.crashed) why.push('the check stopped: ' + clean.crashed)
  // The check exists and the thing does not: RED, with the first missing name. The broken run cannot be tried until it is built.
  if (clean.not_built) { clean.measured = clean.measured ? `${clean.measured}; then ${clean.not_built}` : clean.not_built; for (const a of clean.asserts) if (!a.ok) why.push(`${a.name}: ${a.got}`); return { size, status: 'RED', why: [clean.not_built, ...why], clean, bent: null, mustGoRed: 'not proven yet: the check ends at a missing name, so its broken run cannot be tried', proven: false, flipped: [] } }
  for (const a of clean.asserts) if (!a.ok) why.push(`${a.name}: ${a.got}${a.want ? ` (needs ${a.want})` : ''}`)
  if (!clean.could_not_start && !clean.asserts.some(a => a.kind === 'stored')) why.push('the check judged no stored data')
  if (!clean.could_not_start && !clean.asserts.some(a => a.kind === 'shown')) why.push('the check judged nothing on the screen after a reload')
  for (const c of clean.todos) why.push('no check yet for: ' + c)
  let bent = null, flipped = []
  if (!clean.could_not_start) {
    bent = await runOnce(bar, size, file, true)
    const was = failedNames(clean)
    flipped = [...failedNames(bent)].filter(n => !was.has(n) && clean.asserts.some(a => a.name === n))
    if (bent.crashed && !clean.crashed) flipped.push('the check stopped: ' + bent.crashed)
    // The clean run found every name; broken, one is gone after the break was made. That is the break showing. (It was missed: the runner's own fault.)
    if (bent.not_built && bent.sabotaged && !clean.not_built) flipped.push(bent.not_built.replace('not built: ', 'gone once broken: '))
  }
  const mustGoRed = !bent ? 'not run' : !bent.sabotaged ? 'CHECK BROKEN: it has no deliberate break' : flipped.length ? `went red as it must (${bent.sabotaged}): ${flipped.length} thing${flipped.length === 1 ? '' : 's'} turned red` : failedNames(clean).size ? `not proven yet: with it broken (${bent.sabotaged}) nothing more turned red, because the clean run was already red there` : `CHECK BROKEN: it did not go red when broken (${bent.sabotaged})`
  if (bent && !flipped.length) why.push(mustGoRed)
  // Proven only when this very run, start to end, went red on being broken. Anything proved by an earlier, shorter version of the check does not count.
  if (!why.length && !flipped.length) why.push(mustGoRed)
  return { size, status: why.length ? 'RED' : 'GREEN', why, clean, bent, mustGoRed, proven: flipped.length > 0, flipped }
}

const save = opt('save', ''), about = opt('about', '') // --about "production build of 1e83a6d2": what was running, kept with the result and printed on the board
/** Kept after every bar, so a run that is cut short still leaves what it measured. */
function keep(r) {
  if (!save || r.status === 'NOT WRITTEN') return
  const kept = existsSync(save) ? JSON.parse(readFileSync(save, 'utf8')) : {}, at = new Date().toISOString(), was = kept[r.bar.id]
  const sizes = (onlySize && was ? [...was.sizes.filter(s => !r.sizes.some(x => x.size === s.size)), ...r.sizes] : r.sizes).map(s => ({ size: s.size, status: s.status, mustGoRed: s.mustGoRed, proven: s.proven === true, at: s.at ?? at, about: s.about ?? about, clean: { measured: s.clean.measured, asserts: s.clean.asserts, todos: s.clean.todos, notes: s.clean.notes, crashed: s.clean.crashed, could_not_start: s.clean.could_not_start, not_built: s.clean.not_built } }))
  kept[r.bar.id] = { status: sizes.every(s => s.status === 'GREEN') && r.bar.sizes.every(z => sizes.some(s => s.size === z)) ? 'GREEN' : 'RED', at, sizes }
  writeFileSync(save, JSON.stringify(kept, null, 1))
}
const wanted = BARS.filter(b => !only || String(only).split(',').includes(String(b.id))) // --bar 4 or --bar 4,5,6
if (has('board-only')) wanted.length = 0 // --board-only --save <file> --md <file>: only write the board from what is kept
else if (!wanted.length) { console.log('No bar ' + only); process.exit(2) }
const results = []
for (const bar of wanted) {
  const file = here(`../${SUITE}/checks/bar-${String(bar.id).padStart(2, '0')}.mjs`)
  if (!existsSync(file)) { results.push({ bar, status: 'NOT WRITTEN', sizes: [] }); console.log(`bar ${bar.id}  NOT WRITTEN`); continue }
  const sizes = []
  for (const size of bar.sizes.filter(s => !onlySize || s === onlySize)) {
    const r = await judge(bar, size, file); sizes.push(r)
    console.log(`bar ${bar.id}  ${size}  ${r.status}  ${r.clean.measured}`)
    for (const a of r.clean.asserts) console.log(`    ${a.ok ? 'ok ' : 'RED'} [${a.kind}] ${a.name}${a.got ? ': ' + a.got : ''}${!a.ok && a.want ? ` (needs ${a.want})` : ''}`)
    for (const c of r.clean.todos) console.log(`    RED [no check yet] ${c}`)
    for (const n of r.clean.notes) console.log(`    note: ${n}`)
    if (r.clean.crashed) console.log('    RED the check stopped: ' + r.clean.crashed)
    if (r.clean.not_built) console.log('    RED ' + r.clean.not_built)
    if (r.clean.could_not_start) console.log('    RED could not start: ' + r.clean.could_not_start)
    console.log('    must go red: ' + r.mustGoRed)
    if (r.bent?.crashed) for (const n of r.bent.notes.slice(-1)) console.log('      broken run: ' + n)
    if (has('break') && r.bent) for (const a of r.bent.asserts) console.log(`      broken run: ${a.ok ? 'ok ' : 'RED'} ${a.name}${a.got ? ': ' + a.got : ''}`)
  }
  if (!sizes.length) { console.log(`bar ${bar.id}  is not judged at ${onlySize} size`); continue }
  results.push({ bar, status: sizes.every(s => s.status === 'GREEN') ? 'GREEN' : 'RED', sizes })
  keep(results[results.length - 1])
}

// --save <file>: this run's results are kept, bar by bar, so the scoreboard can be written from several short runs (the dev server may only be
// held for a few minutes at a time). --md with --save writes the board from everything kept; a bar whose check has not been run says so, and is red.
if (save) {
  const kept = existsSync(save) ? JSON.parse(readFileSync(save, 'utf8')) : {}, at = new Date().toISOString()
  writeFileSync(save, JSON.stringify(kept, null, 1))
  if (md) { results.length = 0; for (const bar of BARS) { const k = kept[bar.id], file = here(`../${SUITE}/checks/bar-${String(bar.id).padStart(2, '0')}.mjs`); results.push(k ? { bar, status: k.status, sizes: k.sizes } : existsSync(file) ? { bar, status: 'RED', sizes: [], unrun: true } : { bar, status: 'NOT WRITTEN', sizes: [] }) } }
}
const count = s => results.filter(r => r.status === s).length
console.log(`\n${results.length} bars: ${count('GREEN')} green, ${count('RED')} red, ${count('NOT WRITTEN')} not written`)

if (md) {
  if ((only || onlySize) && !save) { console.log('The scoreboard file is only written from a full run (no --bar, no --size), or from kept results (--save).'); process.exit(2) }
  const key = await db.shop().catch(() => ({})), git = (() => { try { return execSync('git rev-parse --short HEAD', { cwd: here('.') }).toString().trim() } catch { return 'unknown' } })()
  const cell = s => String(s).replace(/\|/g, '/').replace(/\n/g, ' ')
  const line = r => r.unrun ? 'the check is written and has not been run yet' : r.status === 'NOT WRITTEN' ? 'no check written yet' : r.sizes.map(s => `${s.size}${s.about ? ` (${s.about})` : ''}: ${s.clean.measured || (s.clean.crashed ? 'the check stopped' : 'nothing measured')}`).join('. ')
  const L = []
  L.push('# ' + TITLE, '')
  L.push(`Written by \`node scripts/team-bars/run.mjs${SUITE === 'team-bars' ? '' : ' --suite ' + SUITE} --md ${BOARD}\` from a real run. Do not edit by hand: run it again.`, '')
  L.push(`- Run on ${key.today ?? 'unknown'} (venue day), code at commit \`${git}\`, against the 35-person pretend shop (\`SHOP=big\`, week of ${key.week_start ?? 'unknown'}). No real database was touched.`)
  L.push('- The app ran on the development server, which is slower than the built app. Every time below is from that server, unless the line names another build or branch in brackets.')
  L.push('- GREEN needs every pass condition of the bar proved at every size it is judged at, from stored data and from the screen after a reload, and the check must go red when one thing is deliberately broken. NOT WRITTEN counts as red.')
  L.push('- "Goes red when broken" is yes only when the whole check, as it is now, ran to its end at every size and turned red on its deliberate break. A check that stops at a missing name is "not yet", whatever an earlier version of it proved.')
  L.push('', `**${count('GREEN')} green, ${count('RED')} red, ${count('NOT WRITTEN')} not written, of ${results.length}.**`, '')
  const proven = r => r.status === 'NOT WRITTEN' ? '' : r.unrun || !r.sizes.length ? 'not yet' : r.sizes.every(s => s.proven === true) && r.bar.sizes.every(z => r.sizes.some(s => s.size === z)) ? 'yes' : 'not yet'
  L.push('| Bar | Result | Goes red when broken | Measured | What it is |', '|---|---|---|---|---|')
  for (const r of results) L.push(`| ${r.bar.id} | ${r.status} | ${proven(r)} | ${cell(line(r))} | ${cell(r.bar.words.split('. ')[0].replace(/\.$/, ''))} |`)
  L.push('', '## What is behind each written check', '')
  for (const r of results.filter(x => x.status !== 'NOT WRITTEN' && !x.unrun)) {
    L.push(`### Bar ${r.bar.id}: ${r.status}`, '', r.bar.words, '')
    for (const s of r.sizes) {
      L.push(`**${s.size} (${SIZES[s.size].width}x${SIZES[s.size].height}): ${s.status}.** ${s.clean.measured}`, '')
      for (const a of s.clean.asserts) L.push(`- ${a.ok ? 'ok' : 'RED'}, ${a.kind === 'stored' ? 'stored data' : 'on screen after a reload'}: ${a.name}${a.got ? `: ${a.got}` : ''}${!a.ok && a.want ? ` (needs ${a.want})` : ''}`)
      for (const c of s.clean.todos) L.push(`- RED, no check yet: ${c}`)
      if (s.clean.crashed) L.push('- RED, the check stopped: ' + s.clean.crashed)
      if (s.clean.not_built) L.push('- RED, ' + s.clean.not_built)
      if (s.clean.could_not_start) L.push('- RED, could not start: ' + s.clean.could_not_start)
      for (const n of s.clean.notes) L.push(`- note: ${n}`)
      L.push(`- must go red: ${s.mustGoRed}`, '')
    }
  }
  writeFileSync(md, L.join('\n') + '\n')
  console.log('wrote ' + md)
}
process.exit(results.every(r => r.status === 'GREEN') ? 0 : 1)
