export const runtime = "nodejs";
// ROSTER-ONE — no model call any more, so this answers in seconds (it was 300 for a 4,000-token answer).
export const maxDuration = 60;
export const dynamic = "force-dynamic";

import { createServerSupabaseClient } from "@/lib/supabase-server";
import { NextResponse } from "next/server";
import { withErrorCapture, withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { mondayOf, venueMonday } from '@/lib/staff/schedule-week'
import { setBuildOpenings } from '@/lib/staff/build-openings'
import { draftRosterWeek, RosterDraftError, type DraftWeek } from '@/lib/staff/scheduler-load'
import { existsMessage, readWeek, saveWeek, type RosterExists } from '@/lib/staff/roster-store'
import { validateOptionalBody, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ id: z.string().optional() }).passthrough()

// M21 — generate a roster for one week (a YYYY-MM-DD string; defaults to this week). The handler keeps its own messages.
const YMD = /^\d{4}-\d{2}-\d{2}$/
const RosterGenerateBody = z.object({
  week_starting: z.string().nullish(),
  /** The demand forecast on screen. It scales the venue's own sales; it never creates demand. */
  forecast: z.array(z.object({ date: z.string(), predicted_revenue: z.number().nullish() }).passthrough()).max(31).nullish(),
  /** Fewest people on at once while open. */
  min_cover: z.number().int().min(1).max(20).nullish(),
  /** Public holidays the owner has said the venue is open on. */
  open_holidays: z.array(z.string()).max(14).nullish(),
  /** The owner chose to replace what the week already has. */
  replace: z.boolean().nullish(),
}).passthrough()

// M21 — edit a roster: its status, its list of shifts, or its name. The handler keeps its own messages.
const RosterPatchBody = z.object({
  status: z.string().nullish(),
  shifts: z.array(z.unknown()).nullish(),
  name: z.string().nullish(),
}).passthrough()

// CANON-RAIL-1 beachhead — GET keeps its own local getBid(): its no-business response is
// `{ rosters: [] }` (200), not the standard `{ error: 'No business' }` (400) withBusinessContext
// returns, so migrating it would change behavior. POST/PATCH/DELETE below already use the
// standard shape and move onto the rail. Extend-never-remove: this local helper stays for GET.
async function getBid(supabase: ReturnType<typeof createServerSupabaseClient>, userId: string) {
  const { data: active } = await supabase.from("user_active_business").select("business_id").eq("user_id", userId).maybeSingle();
  if (active?.business_id) return active.business_id as string;
  const { data } = await supabase.from("businesses").select("id,name").eq("user_id", userId).eq("is_active", true).order("created_at", { ascending: true }).limit(1).maybeSingle();
  return data?.id ?? null;
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const bid = await getBid(supabase, user.id);
  if (!bid) return NextResponse.json({ rosters: [] });

  const { data, error } = await supabase.from("pos_roster_templates").select("*").eq("business_id", bid).order("week_starting", { ascending: false }).limit(20);
  if (error?.code === "42P01") return NextResponse.json({ rosters: [] });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ rosters: data ?? [] });
}

/**
 * POST — generate one week's roster as a DRAFT the roster grid, publish and the staff portal all read.
 *
 * ROSTER-ONE (23 Dec 2026). This asked a model for the whole week and saved the answer to
 * pos_roster_templates, a table nothing staff-facing reads, so a generated roster never reached anyone;
 * a cut-off answer became an empty roster with a 200. Now: the code scheduler places the shifts, the award
 * engine prices them, and the draft goes to pos_rosters under the week's Monday. Nobody is told until the
 * owner publishes. A week that already has a roster is only replaced when the owner says so (replace: true).
 */
async function _POST(req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const bodyParsed = await validateOptionalBody(req, RosterGenerateBody);
  if ('error' in bodyParsed) return bodyParsed.error;
  const body = bodyParsed.data;
  const timezone = await resolveBusinessTimezone(bid);
  const asked = body.week_starting ?? venueMonday(timezone);
  if (!YMD.test(asked)) return NextResponse.json({ error: "week_starting must be a date like 2026-12-28" }, { status: 400 });
  const weekStart = mondayOf(asked);
  const replace = body.replace === true;

  if (!replace) {
    // Asked before any work, so the owner gets the choice at once. saveWeek checks again as it writes.
    const now = await readWeek(supabase, bid, weekStart, timezone);
    if (now.row && (now.stored > 0 || now.published)) return alreadyThere({ published: now.published, shift_count: now.shifts.length, unreadable: now.skipped });
  }

  let draft: DraftWeek;
  try {
    draft = await draftRosterWeek(bid, weekStart, {
      minCover: body.min_cover ?? undefined,
      openHolidays: body.open_holidays ?? undefined,
      forecast: (body.forecast ?? []).map(f => ({ date: f.date, predicted_revenue: f.predicted_revenue ?? null })),
    });
  } catch (e) {
    if (e instanceof RosterDraftError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }

  const extras = {
    shifts: draft.shifts, reasoning: draft.reasoning, warnings: draft.warnings, holidays: draft.holidays, days: draft.days, basis: draft.basis,
    total_hours: draft.total_hours, total_cost_cents: draft.total_cost_cents, unknown_cost_shifts: draft.unknown_cost_shifts,
  };
  // Nothing placed: say why and leave the week as it is, rather than save an empty roster over it.
  if (!draft.shifts.length) return NextResponse.json({ roster: null, ...extras });

  const saved = await saveWeek(supabase, {
    businessId: bid, weekStart, timezone, shifts: draft.shifts, totalHours: draft.total_hours, totalCostCents: draft.total_cost_cents,
    status: "draft", outletId: draft.outlet_id, replace, extra: { generated_by_agent: true, aria_reasoning: draft.reasoning },
  });
  if (!saved.ok) return 'exists' in saved ? alreadyThere(saved.exists) : NextResponse.json({ error: saved.error }, { status: 500 });
  try { await setBuildOpenings(bid, draft.outlet_id, weekStart, draft.openings) } catch (e) { console.error('[aria/roster] open shifts:', e instanceof Error ? e.message : String(e)) }
  return NextResponse.json({ roster: { ...saved.roster, week_starting: weekStart }, /* TEAM-5 — staff still see the published week; this draft waits beside it */ waiting: saved.waiting === true, ...extras });
}

function alreadyThere(exists: RosterExists) {
  return NextResponse.json({ error: existsMessage(exists), code: "roster_exists", exists }, { status: 409 });
}

async function _PATCH(req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

  const parsed = await validateOptionalBody(req, RosterPatchBody);
  if ('error' in parsed) return parsed.error;
  const body = parsed.data;
  const allowed: Record<string, unknown> = {};
  if (body.status !== undefined) {
    allowed.status = body.status;
    if (body.status === "approved") allowed.approved_at = new Date().toISOString();
    if (body.status === "published") allowed.published_at = new Date().toISOString();
  }
  if (body.shifts !== undefined) allowed.shifts = body.shifts;
  if (body.name !== undefined) allowed.name = body.name;

  const { data, error } = await supabase.from("pos_roster_templates").update(allowed).eq("id", id).eq("business_id", bid).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ roster: data });
}

async function _DELETE(req: Request, _context: unknown, { supabase, businessId: bid }: BusinessContext) {
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  const { error } = await supabase.from("pos_roster_templates").delete().eq("id", id).eq("business_id", bid);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export const GET = withErrorCapture('aria/roster', _GET)
export const POST = withBusinessContext('aria/roster', _POST)
export const PATCH = withBusinessContext('aria/roster', _PATCH)
export const DELETE = withBusinessContext('aria/roster', _DELETE)
