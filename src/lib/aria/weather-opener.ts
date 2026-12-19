// MOBILE-CHECK-2 F4 — say the weather once.
//
// Found live on 19 Dec 2026, dashboard "Today's business plan":
//   "It's 19°C and cloudy in Melbourne today — Mild conditions today (19°C, cloudy) — no
//    significant weather impact expected."
// /api/aria/business-brain prefixes the summary with its own weather opener, then appends
// getWeatherContext()'s business_impact, whose mild-day fallback restates the same reading
// (get-weather-context.ts computeBusinessImpact) — and whose hot-day line repeats the temperature.
// The opener already states temperature, condition and city, so anything in the impact that only
// restates them is removed here. computeBusinessImpact() itself is untouched (its text is the
// weather signal's own wording, and the business-brain opener is its only consumer today).

export interface WeatherOpenerInput {
  today: { temp_c: number; condition: string }
  location: string
  business_impact: string
}

/** Strip the parts of business_impact that restate the reading the opener already gives. */
export function impactWithoutRestatement(impact: string): string {
  return (impact ?? '')
    .trim()
    // "Mild conditions today (19°C, cloudy) — …" / "Mild conditions (19°C, cloudy) — …"
    .replace(/^mild conditions(?: today)?\s*\([^)]*\)\s*[—–-]\s*/i, '')
    // "Hot day (34°C) — …" → "Hot day — …"
    .replace(/\s*\(\s*-?\d+(?:\.\d+)?\s*°C\s*\)/g, '')
    .trim()
}

/** The one-sentence weather opener for the daily business plan, ending in a space (or ''). */
export function composeWeatherOpener(w: WeatherOpenerInput | null | undefined): string {
  if (!w) return ''
  const city = (w.location ?? '').split(',')[0].trim()
  const where = city ? ` in ${city}` : ''
  const head = `It's ${w.today.temp_c}°C and ${w.today.condition}${where} today`
  const impact = impactWithoutRestatement(w.business_impact)
  return impact ? `${head} — ${impact} ` : `${head}. `
}
