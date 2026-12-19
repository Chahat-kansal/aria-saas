/**
 * ASK-PARITY-1 PHASE 2 — ONE RENDERER DELEGATES TO THE OTHER.
 *
 * Two block renderers exist: `components/dashboard/BlockRenderer` (the Ask Aria surfaces and the
 * briefing card) and `components/aria/BlockRenderer` (the POS chat). The dashboard one drew 24 of
 * the 33 block types; the other 9 — slides, infographic, spreadsheet, proposal cards, task plans,
 * styled charts, menu lists, recommendation and action cards — fell through to its text fallback,
 * so the owner saw a title where Aria had built a deck or a spreadsheet.
 *
 * Rather than a third copy of those 9 renderers, the dashboard renderer hands exactly these types
 * to the aria renderer. The list is explicit (not "anything I don't know") so an unknown or
 * malformed type still gets the dashboard's quiet text fallback, never the aria renderer's red
 * "Unsupported block" chip on an owner-facing surface.
 */

/** Types the dashboard renderer draws itself. */
export const DASHBOARD_NATIVE_BLOCK_TYPES: readonly string[] = [
  'lead', 'text', 'chart', 'metric_row', 'brain_readouts', 'council_split', 'action_list',
  'action_single', 'html', 'live_render', 'data_table', 'kpi_card', 'comparison_table', 'pushback',
  'animated_kpi', 'bold_metric', 'bento_grid', 'progress_bars', 'activity_stream', 'alert_card',
  'ai_reasoning', 'clay_chart', 'kinetic_text', 'aurora_summary',
]

/** Types the dashboard renderer delegates to `components/aria/BlockRenderer`. */
export const ARIA_DELEGATED_BLOCK_TYPES: readonly string[] = [
  'styled_chart', 'spreadsheet', 'menu_list', 'recommendation_card', 'action_card', 'slides',
  'infographic', 'task_plan', 'proposal_card',
]

export function delegatesToAriaRenderer(type: string | null | undefined): boolean {
  return typeof type === 'string' && ARIA_DELEGATED_BLOCK_TYPES.includes(type)
}
