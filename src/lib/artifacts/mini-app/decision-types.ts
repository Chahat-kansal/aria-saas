// SIM-1 — the decision part of a mini-app spec. Data only: the model writes it, decision.ts re-reads it
// into this closed shape, decision-core.ts evaluates it, and fixed code draws it.

export type VerdictTone = 'good' | 'warn' | 'bad' | 'neutral'
/** First rule whose `when` is true wins. The last rule is always `when: "1"` (the "otherwise"). */
export interface VerdictRule { when: string; answer: string; text: string; tone: VerdictTone }
export interface Scenario { key: string; label: string; note?: string; values: Record<string, number | boolean> }
export interface DecisionChart { type: 'line' | 'bars'; title: string; x?: string; series: string[] }
/** Solve `field` so that output `output` equals `target` (a formula). */
export interface BreakEven { label: string; field: string; output: string; target: string }
export type DecisionBlock =
  | { block: 'text'; title?: string; text: string }
  | { block: 'inputs'; title?: string; keys: string[] }
  | { block: 'numbers'; title?: string; keys: string[] }
  | { block: 'chart'; chart: number }
  | { block: 'scenarios' | 'compare' | 'breakeven' | 'changes'; title?: string }

export interface DecisionPart {
  question: string
  primary: string
  verdict: VerdictRule[]
  scenarios: Scenario[]
  charts: DecisionChart[]
  breakeven: BreakEven[]
  layout: DecisionBlock[]
}
