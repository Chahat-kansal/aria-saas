import { describe, it, expect } from 'vitest'
import { composeWeatherOpener, impactWithoutRestatement } from './weather-opener'

const w = (business_impact: string, temp_c = 19, condition = 'cloudy') =>
  ({ today: { temp_c, condition }, location: 'Melbourne,AU', business_impact })

describe('composeWeatherOpener', () => {
  it('says the live 19 Dec reading once', () => {
    const out = composeWeatherOpener(w('Mild conditions today (19°C, cloudy) — no significant weather impact expected.'))
    expect(out).toBe("It's 19°C and cloudy in Melbourne today — no significant weather impact expected. ")
    expect(out.match(/19°C/g)).toHaveLength(1)
    expect(out.match(/cloudy/g)).toHaveLength(1)
  })
  it('also handles the signals/weather.ts wording ("Mild conditions (…)")', () => {
    expect(composeWeatherOpener(w('Mild conditions (19°C, cloudy) — no significant weather impact expected.')))
      .toBe("It's 19°C and cloudy in Melbourne today — no significant weather impact expected. ")
  })
  it('drops a repeated temperature but keeps the actual advice', () => {
    const out = composeWeatherOpener(w('Hot day (34°C) — cold drinks and refrigerated products will spike.', 34, 'hot'))
    expect(out).toBe("It's 34°C and hot in Melbourne today — Hot day — cold drinks and refrigerated products will spike. ")
    expect(out.match(/34°C/g)).toHaveLength(1)
  })
  it('keeps impact text that does not restate the reading, untouched', () => {
    const impact = 'Rain today — expect foot traffic down 20–40%. Delivery and online orders may increase.'
    expect(composeWeatherOpener(w(impact, 14, 'rainy'))).toBe(`It's 14°C and rainy in Melbourne today — ${impact} `)
  })
  it('no impact → plain sentence; no weather → empty prefix', () => {
    expect(composeWeatherOpener(w(''))).toBe("It's 19°C and cloudy in Melbourne today. ")
    expect(composeWeatherOpener(null)).toBe('')
  })
  it('impactWithoutRestatement is idempotent', () => {
    const once = impactWithoutRestatement('Mild conditions today (19°C, cloudy) — no significant weather impact expected.')
    expect(impactWithoutRestatement(once)).toBe(once)
  })
})
