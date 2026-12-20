// FIX-HONESTY-1 — what the Ask Aria welcome may claim about the business's connection state.
//
// Live bug (phone audit, 20 Dec 2026, a brand-new retail business with no products, sales, stock,
// customers or staff): the welcome read "Morning. One thing stood out. Takings today A$0.00.
// Connected to your till, stock and people" under a "Connected" pill — while the dashboard on the
// same account said every source was "Not connected". In the SETUP stage the one "notice" is the
// next setup step, not a finding, and nothing is connected yet. The copy now says exactly that.
//
// Pure so it can be tested; the stage comes from the server (ax-context.ts → lifecycle.stage).

export type AxStage = 'setup' | 'early' | 'trading' | null | undefined

export interface WelcomeCopy {
  /** The status pill when idle. */
  pill: string
  /** The line under the headline. */
  tagline: string
  /** Replaces the "N things stood out" clause, or null to keep the computed headline. */
  headlineEm: string | null
}

export function welcomeCopy(stage: AxStage, revenueText: string | null): WelcomeCopy {
  if (stage === 'setup') {
    return {
      pill: 'Not set up yet',
      tagline: 'Nothing is connected yet. Add your products or connect your till, and I’ll read your day from real sales.',
      headlineEm: 'Let’s get you set up.',
    }
  }
  // FIX-ROUND-3A P6 (audit N13) — an UNKNOWN stage (the payload is still loading, or the lifecycle
  // read failed) used to fall through to the trading copy, so every owner briefly saw "Connected to
  // your till, stock and people" — including a setup business with nothing connected. Unknown claims
  // nothing about connections.
  if (stage == null) {
    return {
      pill: 'Ready',
      tagline: revenueText ? 'Takings today ' + revenueText + '.' : '',
      headlineEm: null,
    }
  }
  return {
    pill: 'Connected',
    tagline: revenueText
      ? 'Takings today ' + revenueText + '. Connected to your till, stock and people.'
      : 'Nothing through the till yet today. Connected to your till, stock and people.',
    headlineEm: null,
  }
}
