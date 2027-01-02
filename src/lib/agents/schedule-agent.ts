import { BaseAgent } from './base-agent';
import type { AgentType, AgentDecisionInput, AgentRunResult } from './types';
import { addDaysYmd } from '@/lib/date-au';
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone';
import { mondayOf, venueToday } from '@/lib/staff/schedule-week';
import { onlyFixed } from '@/lib/staff/roster-pattern';
import { loadAuto } from '@/lib/staff/auto-roster-store';
import { setBuildOpenings } from '@/lib/staff/build-openings';
import { draftRosterWeek, RosterDraftError } from '@/lib/staff/scheduler-load';
import { readWeek, saveWeek } from '@/lib/staff/roster-store';
import { proposalChecks } from '@/lib/staff/roster-check-load';

/**
 * The nightly schedule agent: drafts NEXT week's roster for the owner to look at. It never publishes.
 *
 * ROSTER-ONE (23 Dec 2026). It wrote a new roster every night starting "tomorrow" (so week_start was any
 * weekday), as one row per person per hour, with till-login ids instead of staff records, a flat $25 rate and
 * server-clock hours, with no regard for leave or rest between shifts. 211 such rows are live; the roster
 * grid and the staff portal cannot open them. Now it uses the one scheduler every other roster button uses, writes the shape the grid
 * and portal read, under a Monday, once — and leaves a week alone as soon as it holds anything.
 *
 * One roster per business, on the default outlet: staff are not tied to an outlet, and scheduling the same
 * people at each outlet (what it did) put them in two places at once.
 *
 * No model call. The explanation is the scheduler's own, so it can only say what it did.
 */
export class ScheduleAgent extends BaseAgent {
  type: AgentType = 'schedule';

  async run(business_id: string): Promise<AgentRunResult> {
    const started = Date.now();
    const errors: Error[] = [];
    const settings = await this.getSettings(business_id);
    const done = (decisions: AgentRunResult['decisions'] = []): AgentRunResult => ({ decisions, errors, duration_ms: Date.now() - started });
    if (!settings.enabled) return done();

    try {
      // TEAM-5 — once the owner has picked a day for the roster to build itself, that is the only one that drafts. Two would race for the week.
      if ((await loadAuto(business_id)).on) return done();
      const timezone = await resolveBusinessTimezone(business_id);
      const weekStart = addDaysYmd(mondayOf(venueToday(timezone)), 7);
      const now = await readWeek(this.supabase, business_id, weekStart, timezone);
      const around = !!now.row && !now.published && !now.skipped && onlyFixed(now.shifts);   // TEAM-5 — a repeating pattern does not stop the rest being drafted
      if (now.row && !around && (now.stored > 0 || now.published)) {
        const result = done();
        await this.logRun(business_id, result);
        return result;
      }

      const draft = await draftRosterWeek(business_id, weekStart);
      if (!draft.shifts.length || !draft.outlet_id) {
        const result = done();
        await this.logRun(business_id, result);
        return result;
      }
      const saved = await saveWeek(this.supabase, {
        businessId: business_id, weekStart, timezone, shifts: draft.shifts, totalHours: draft.total_hours, totalCostCents: draft.total_cost_cents,
        status: 'draft', outletId: draft.outlet_id, replace: around, by: { user_id: null, name: 'Aria, by itself' }, extra: { generated_by_agent: true, aria_reasoning: draft.reasoning },
      });
      if (!saved.ok) {
        if ('error' in saved) throw new Error('pos_rosters write failed: ' + saved.error);
        return done();
      }

      try { await setBuildOpenings(business_id, draft.outlet_id, weekStart, draft.openings) } catch (e) { console.error('[schedule-agent] open shifts:', e instanceof Error ? e.message : String(e)) }

      const { data: outlet } = await this.supabase.from('pos_outlets').select('name').eq('id', draft.outlet_id).maybeSingle();
      const openDays = draft.days.filter(d => d.status === 'open');
      const covered = openDays.filter(d => !draft.gaps.some(g => g.date === d.date)).length;
      const check = await proposalChecks(business_id, weekStart, draft.shifts, draft.outlet_id);   // MB12
      const decision: AgentDecisionInput = {
        business_id, agent_type: 'schedule',
        decision_data: {
          outlet_id: draft.outlet_id, outlet_name: (outlet as { name?: string } | null)?.name ?? null,
          week_start: weekStart, shift_count: draft.shifts.length, total_hours: draft.total_hours,
          total_cost_cents: draft.total_cost_cents, unknown_cost_shifts: draft.unknown_cost_shifts,
          coverage_gaps: draft.gaps, warnings: [...draft.warnings, ...check.found], award_check: check.line, basis: draft.basis,
        },
        reasoning: [draft.reasoning, ...draft.warnings, check.line].join(' '),
        // Measured, not a feeling: the share of open days with every hour covered.
        confidence_score: openDays.length ? +(covered / openDays.length).toFixed(2) : 0,
        // A roster has no known dollar impact. It used to claim the week's whole takings as "protected".
        projected_impact_cents: 0,
        expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(),
      };
      const result = done(await this.saveDecisions([decision]));
      await this.logRun(business_id, result);
      return result;
    } catch (e) {
      // No staff or no opening hours is the owner's to fix, not a fault.
      if (e instanceof RosterDraftError) return done();
      errors.push(e instanceof Error ? e : new Error(String(e)));
      return done();
    }
  }
}
