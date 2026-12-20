// PARITY-9 P3 (C15, J5 — the part that needs no founder decision) — Aria-made STARTER RECIPES.
//
// A recipe is a saved question the owner runs in Ask with one tap. These are written by Aria (this file),
// carry NO business's data and are the same for every business — so the "never another venue's data"
// rule of C15 holds by construction. The cross-business gallery ("the end-of-month pack a Geelong café
// uses") and business-saved recipes shared with the team are PARKED (founder decision / DDL 13).
//
// Every prompt is a QUESTION or a request to MAKE something for the owner to read. None of them asks
// Aria to send, spend, or change stock/prices/rosters — the eval (tasks-parity9.ts) proves none of them
// reaches the action planner, and that each reaches a lane with business context — EVEN when the
// classifier calls it 'general' (each prompt carries a business anchor the router already reads:
// "my takings", "my sales", "my roster", "my regulars"; four first drafts lacked one and the eval caught it).

export type RecipeVertical = 'cafe' | 'restaurant' | 'retail'

export interface StarterRecipe {
  id: string
  title: string
  blurb: string
  /** Empty = every vertical. */
  verticals: RecipeVertical[]
  prompt: string
}

export const STARTER_RECIPES: readonly StarterRecipe[] = [
  { id: 'month-end-pack', title: 'End-of-month pack', blurb: 'Takings by week, best and worst sellers, labour share, three changes.', verticals: [],
    prompt: 'Make me an end-of-month pack for last month: takings by week, my best and worst sellers, labour cost as a share of sales, and three things to change next month.' },
  { id: 'monday-check', title: 'Monday morning check', blurb: 'Last week against the week before, in one screen.', verticals: [],
    prompt: 'How did my takings go last week compared with the week before? Average sale too, and my busiest and quietest day.' },
  { id: 'slow-hours', title: 'Slow-hour fixer', blurb: 'Your quietest day and hour, and what to try.', verticals: [],
    prompt: 'Which day and hour were slowest for my sales last month, and what could I try to lift them?' },
  { id: 'roster-vs-takings', title: 'Roster vs takings', blurb: 'Where you are over- or under-staffed this week.', verticals: ['cafe', 'restaurant'],
    prompt: 'Compare my roster this week with the takings I expect — where am I over-staffed or under-staffed?' },
  { id: 'waste-watch', title: 'Waste watch', blurb: 'What you threw out most, and what it cost.', verticals: ['cafe', 'restaurant'],
    prompt: 'What did I waste most last month, and what did it cost me?' },
  { id: 'bas-prep', title: 'BAS prep', blurb: 'GST collected and paid last quarter, and what is missing.', verticals: [],
    prompt: 'Get my BAS for last quarter ready to check: GST collected, GST paid, and anything missing from my records.' },
  { id: 'reorder-list', title: 'This week’s reorder list', blurb: 'What to reorder, from what sells and what is on hand.', verticals: ['retail', 'cafe'],
    prompt: 'What should I reorder this week, based on what is selling and what I have on hand?' },
  { id: 'margin-check', title: 'Thin-margin check', blurb: 'Products earning the least per sale.', verticals: ['retail', 'restaurant', 'cafe'],
    prompt: 'Which of my products have the thinnest margins, and how much do they sell?' },
  { id: 'regulars-missing', title: 'Regulars gone quiet', blurb: 'Regulars who have not been back lately.', verticals: [],
    prompt: 'Which of my regulars haven’t been back in the last 30 days?' },
]

/** The recipes for a business's vertical (all of them when the vertical is unknown — never a guess). */
export function recipesFor(industry: string | null | undefined): StarterRecipe[] {
  const v = verticalOf(industry)
  return STARTER_RECIPES.filter(r => !v || r.verticals.length === 0 || r.verticals.includes(v))
}

export function verticalOf(industry: string | null | undefined): RecipeVertical | null {
  const s = String(industry ?? '').toLowerCase()
  if (/caf[eé]|coffee|bakery/.test(s)) return 'cafe'
  if (/restaurant|bistro|bar|pub|dining|takeaway|food/.test(s)) return 'restaurant'
  if (/retail|liquor|bottle|shop|store|grocer|convenience/.test(s)) return 'retail'
  return null
}
