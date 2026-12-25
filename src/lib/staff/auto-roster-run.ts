/**
 * TEAM-5 — the roster that builds itself. Off until the owner switches it on. No model call: the one scheduler every other button uses.
 *
 * On the owner's day, from 5 am on the venue's clock, it drafts the week they chose, site by site. A week with anything in it is left alone.
 * It is a draft: staff see nothing until the owner publishes. Publishing by itself is a second switch, and holds back, in words, when the
 * owner has touched the week, hours are still short, or the roster check finds anything. Safe to run again: each step looks before it acts.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { localWallClock } from './award-pay'
import { dowOf, type AutoRoster, type Build } from './auto-roster'
import { buildOf, changeAuto, loadAuto, withBuild } from './auto-roster-store'
import { setBuildOpenings } from './build-openings'
import { checkWeek } from './roster-check-load'
import { publishWeek } from './roster-publish'
import { readWeek, saveWeek } from './roster-store'
import { onlyFixed } from './roster-pattern'
import { draftRosterWeek, RosterDraftError } from './scheduler-load'
import { mondayOf, venueToday } from './schedule-week'
import { loadSites } from './sites'

const BUILD_HOUR = 5, PUBLISH_HOUR = 9
export async function venuesWithAutoRoster(): Promise<string[]> {
  const { data, error } = await supabaseAdmin.from('agent_settings').select('business_id').eq('agent_type', 'auto_roster').eq('config->>on', 'true').order('business_id').limit(1000)
  if (error) throw new Error('agent_settings read failed: ' + error.message)
  return [...new Set(((data ?? []) as Array<{ business_id: string }>).map(r => r.business_id))]
}
/** The Monday it builds when it runs on this day. */
export const weekBuilt = (a: Pick<AutoRoster, 'ahead'>, today: string) => addDaysYmd(mondayOf(today), 7 * a.ahead)
const say = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

async function build(bid: string, a: AutoRoster, today: string, tz: string, now: Date): Promise<string> {
  const week = weekBuilt(a, today), sites = await loadSites(bid), said: string[] = []
  for (const site of sites.length ? sites : [null]) {
    const where = sites.length > 1 && site ? `${site.name}: ` : ''
    try {
      const have = await readWeek(supabaseAdmin, bid, week, tz, site?.id ?? null)
      const around = !!have.row && !have.published && !have.skipped && onlyFixed(have.shifts)   // a repeating pattern does not stop the rest being built
      if (have.row && !around && (have.stored > 0 || have.published)) { said.push(where + 'the week already had shifts on it, so it was left as it is.'); continue }
      const d = await draftRosterWeek(bid, week, { outletId: site?.id ?? null, now })
      // Only what is still there from the pattern: nobody changed the week while it was being worked out.
      if (around && (await readWeek(supabaseAdmin, bid, week, tz, site?.id ?? null)).row?.updated_at !== have.row!.updated_at) { said.push(where + 'the week changed while it was being built, so it was left as it is.'); continue }
      if (!d.shifts.length) { said.push(where + d.reasoning); continue }
      const s = await saveWeek(supabaseAdmin, { businessId: bid, weekStart: week, timezone: tz, shifts: d.shifts, totalHours: d.total_hours, totalCostCents: d.total_cost_cents, status: 'draft', outletId: d.outlet_id, replace: around, by: { user_id: null, name: 'Aria, by itself' }, extra: { generated_by_agent: true, aria_reasoning: d.reasoning } })
      if (!s.ok) { said.push(where + ('exists' in s ? 'the week already had shifts on it, so it was left as it is.' : 'it could not be saved. Press Draft with Aria on the roster.')); if ('error' in s) console.error('[auto-roster] save:', s.error); continue }
      let opened = 0
      try { opened = (await setBuildOpenings(bid, d.outlet_id, week, d.openings)).made } catch (e) { console.error('[auto-roster] open shifts:', e instanceof Error ? e.message : String(e)) }
      await changeAuto(bid, x => withBuild(x, buildOf(d, 'auto', now.toISOString(), s.roster.updated_at)))
      said.push(`${where}${say(d.shifts.length, 'shift')} drafted${d.gaps.length ? `, ${say(d.gaps.length, 'gap')} left for you${opened ? `, up as ${say(opened, 'open shift')}` : ''}` : ', nothing left short'}.`)
    } catch (e) {
      if (!(e instanceof RosterDraftError)) console.error('[auto-roster]', e instanceof Error ? e.message : String(e))
      said.push(where + (e instanceof RosterDraftError ? e.message : 'it could not be built. Press Draft with Aria on the roster.'))
    }
  }
  const words = said.join(' ')
  await changeAuto(bid, x => ({ ...x, last: { week, day: today, said: words } }))
  return words
}

/** Null = go ahead. Otherwise the reason it waits for the owner. */
async function holdBack(bid: string, b: Build, tz: string): Promise<{ why: string } | { shifts: Awaited<ReturnType<typeof readWeek>>['shifts'] } | null> {
  const w = await readWeek(supabaseAdmin, bid, b.week, tz, b.outlet)
  if (!w.row || w.published) return null   // gone, or the owner has published it: nothing to do or say
  if (!b.saved_at || Date.parse(String(w.row.updated_at)) !== Date.parse(b.saved_at)) return { why: 'You changed it, so it is yours to publish.' }
  if (b.gaps.length) return { why: `${say(b.gaps.length, 'gap')} in it still ${b.gaps.length === 1 ? 'needs' : 'need'} someone.` }
  // 'not_checked' is about the award on file, not this week: it is there every week and would hold every roster back for good.
  const found = (await checkWeek(bid, b.week, w.shifts, b.outlet)).breaches.filter(x => x.kind !== 'not_checked')
  return found.length ? { why: `The roster check found something: ${found[0].text}` } : { shifts: w.shifts }
}
async function publishDue(bid: string, a: AutoRoster, today: string, tz: string): Promise<number> {
  let n = 0
  for (const b of a.builds.filter(x => x.how === 'auto' && !x.held && !x.published_by_aria && x.week > today && localWallClock(x.at, tz).slice(0, 10) <= addDaysYmd(today, -a.publish_after))) {
    const mark = (patch: Partial<Build>) => changeAuto(bid, x => ({ ...x, builds: x.builds.map(y => (y.week === b.week && y.outlet === b.outlet && y.at === b.at ? { ...y, ...patch } : y)) }))
    const h = await holdBack(bid, b, tz)
    if (!h) continue
    if ('why' in h) { await mark({ held: h.why }); continue }
    // Marked first: a second run must never tell the whole team twice. A publish that then fails is handed to the owner.
    await mark({ published_by_aria: true })
    const r = await publishWeek({ db: supabaseAdmin, bid, weekStart: b.week, shifts: h.shifts, site: b.outlet, notifyAll: false, auto: true })
    if (r.status === 200) n++; else await mark({ published_by_aria: false, held: `It could not be published: ${String(r.body.error ?? 'try it yourself')}` })
  }
  return n
}

export async function runAutoRosters(now = new Date()): Promise<{ built: number; published: number; errors: string[] }> {
  let built = 0, published = 0
  const errors: string[] = []
  for (const bid of await venuesWithAutoRoster()) try {
    const a = await loadAuto(bid), tz = await resolveBusinessTimezone(bid), today = venueToday(tz, now), hour = Number(localWallClock(now.toISOString(), tz).slice(11, 13))
    if (!a.on) continue
    if (dowOf(today) === a.build_dow && hour >= BUILD_HOUR && a.last?.day !== today) { await build(bid, a, today, tz, now); built++ }
    else if (a.publish && hour >= PUBLISH_HOUR) published += await publishDue(bid, a, today, tz)
  } catch (e) { errors.push(`${bid}: ${e instanceof Error ? e.message : String(e)}`) }
  return { built, published, errors }
}
