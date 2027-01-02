import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { BUSINESS_TYPES, POS_FEATURES } from '@/lib/industry/business-type'
import { HOW_IT_RUNS, WHERE_TO_SWITCH, isKnownKind, kindBrief, kindBriefForWord, kindClass, kindOfBusiness } from './business-kind'
import { getSystemPrompt } from './get-system-prompt'
import { skillEnabledForIndustry } from './industry-skills'
import { buildSystemPrompt } from './ask/system-prompt'

const src = (p: string) => readFileSync(p, 'utf8')

describe('KIND-1 — what Aria is told about the kind of business', () => {
  it('has facts for every type the POS knows, and no dollar or percentage figure in any of them', () => {
    for (const t of BUSINESS_TYPES) {
      const h = HOW_IT_RUNS[t]
      expect(h.trades.length, t).toBeGreaterThan(20)
      expect(h.lookFirst.length, t).toBeGreaterThan(20)
      expect(h.words.length, t).toBeGreaterThan(5)
      // GROUNDING-TEETH: a margin range in a prompt comes back out as this owner's number.
      expect(`${h.trades} ${h.lookFirst} ${h.words}`, t).not.toMatch(/[$%]|\d+\s*(per ?cent|percent)/i)
    }
  })

  it('a bottle shop is told it has no kitchen or tables, in its own words', () => {
    const k = kindOfBusiness({ industry: 'liquor', industry_subtype: 'Retail Store' })
    expect(k.type).toBe('liquor')
    expect(k.is).toBe('a bottle shop')
    expect(k.how_it_trades).toMatch(/no kitchen/)
    expect(k.its_words).toMatch(/range/)
    expect(k.switched_on).toContain(POS_FEATURES.age_check.label)
    expect(k.not_in_use).toContain(POS_FEATURES.kitchen.label)
    expect(k.not_in_use).toContain(POS_FEATURES.tables.label)
  })

  it('a café is told about the kitchen screen and options, and speaks of a menu', () => {
    const k = kindOfBusiness({ industry: 'cafe' })
    expect(k.switched_on).toEqual(expect.arrayContaining([POS_FEATURES.kitchen.label, POS_FEATURES.modifiers.label, POS_FEATURES.tables.label]))
    expect(k.not_in_use).toContain(POS_FEATURES.shelf_tickets.label)
    expect(k.its_words).toMatch(/menu/)
  })

  it("the owner's own switch wins over the type, both ways", () => {
    const k = kindOfBusiness({ industry: 'liquor', enterprise_policies: { pos_features: { kitchen: true, laybys: false } } })
    expect(k.switched_on).toContain(POS_FEATURES.kitchen.label)
    expect(k.not_in_use).toContain(POS_FEATURES.laybys.label)
    const brief = kindBrief({ industry: 'liquor', enterprise_policies: { pos_features: { kitchen: true } } })
    expect(brief).toMatch(/In use at the till: [^\n]*Kitchen screen/)
  })

  it('a business with no type is said to be treated as retail, with where to set it', () => {
    const k = kindOfBusiness({ industry: null })
    expect(k.type_not_picked).toBe(true)
    expect(k.type).toBe('retail')
    const brief = kindBrief({ industry: '' })
    expect(brief).toMatch(/has not picked a business type/)
    expect(brief).toContain(WHERE_TO_SWITCH)
    expect(kindOfBusiness(null).type).toBe('retail')
  })

  it('the brief says a feature that is not in use can be switched on, and where', () => {
    const brief = kindBrief({ industry: 'cafe' })
    expect(brief).toMatch(/^## What kind of business this is/)
    expect(brief).toMatch(/It is a café\./)
    expect(brief).toMatch(/Not in use here: [^\n]*Shelf tickets/)
    expect(brief).toMatch(new RegExp(`switch any of these on under ${WHERE_TO_SWITCH.replace(/[>]/g, '\\>')}`))
    expect(brief).not.toMatch(/undefined|null|\[object/)
  })

  it('a caller with only the industry word does not state till switches it cannot know', () => {
    const brief = kindBriefForWord('liquor')
    expect(brief).toMatch(/It is a bottle shop\./)
    expect(brief).not.toMatch(/In use at the till|Not in use here/)
  })

  it('knows older wording, and leaves a business that is not a shop or venue alone', () => {
    expect(isKnownKind('Liquor / Bottle shop')).toBe(true)
    expect(isKnownKind('grocery')).toBe(true)
    expect(isKnownKind('retail')).toBe(true)
    expect(isKnownKind('tradie')).toBe(false)
    expect(isKnownKind('warehouse')).toBe(false)
    expect(isKnownKind(null)).toBe(false)
    expect(kindClass('restaurant')).toBe('cafe')
    expect(kindClass('liquor')).toBe('retail')
    expect(kindClass('gym')).toBe('gym')
  })
})

describe('KIND-1 — where the facts reach', () => {
  it('the 26 single-purpose routes: the existing block is kept and the kind is added', () => {
    const liquor = getSystemPrompt('liquor', '{}')
    expect(liquor).toContain('INDUSTRY — LIQUOR RETAIL (AU)')
    expect(liquor).toContain('## What kind of business this is')
    expect(liquor).toContain('It is a bottle shop.')
    // older wording finds the same block
    expect(getSystemPrompt('Liquor / Bottle shop', '{}')).toContain('INDUSTRY — LIQUOR RETAIL (AU)')
    // a type that had no block used to get "general small business knowledge"
    const grocery = getSystemPrompt('grocery', '{}')
    expect(grocery).toContain('It is a grocery shop.')
    expect(grocery).not.toContain('Apply general Australian small business knowledge')
    // a business the POS has no type for is unchanged
    expect(getSystemPrompt('warehouse', '{}')).toContain('INDUSTRY — WAREHOUSE')
    expect(getSystemPrompt('warehouse', '{}')).not.toContain('## What kind of business this is')
    expect(getSystemPrompt('tradie', '{}')).toContain('INDUSTRY: tradie. Apply general Australian small business knowledge.')
  })

  it('the Ask prompt carries the brief it is given', () => {
    const ctx = {
      business_name: 'Sip', industry: 'cafe', kind_brief: kindBrief({ industry: 'cafe' }), owner_name: null, low_stock_items: [],
      memories: [], fresh_signals: [], advice_weights: {}, prediction: null, revenue_today_cents: 0, revenue_week_cents: 0,
      revenue_month_cents: 0, avg_ticket_cents: 0, staff_count: 0, open_support_tickets: 0, pending_aria_actions: 0, currency: 'AUD',
    }
    const prompt = buildSystemPrompt(ctx as never)
    expect(prompt).toContain('## What kind of business this is')
    expect(prompt).toContain('It is a café.')
    expect(buildSystemPrompt({ ...ctx, kind_brief: undefined } as never)).not.toContain('## What kind of business this is')
  })

  it('the main strategy, the council, the till chat and the daily briefing each pass it on', () => {
    expect(src('src/lib/aria/ask/strategies/main.ts')).toMatch(/CURRENT BUSINESS:[^\n]*\n\$\{ctx\.kind_brief/)
    expect(src('src/lib/aria/ask/business-context.ts')).toMatch(/kind_brief: kindBrief\(biz/)
    expect(src('src/lib/aria/ask/business-context.ts')).toMatch(/select\('name,industry,industry_subtype,enterprise_policies,/)
    expect(src('src/lib/aria/get-business-context.ts')).toMatch(/kind_of_business: kindOfBusiness\(biz\)/)
    expect(src('src/app/api/aria/pos-chat/route.ts')).toMatch(/\$\{kindBrief\(biz\)\}/)
    expect(src('src/app/api/aria/pos-chat/route.ts')).toMatch(/industry_subtype,enterprise_policies/)
    expect(src('src/app/api/aria/daily-briefing/route.ts')).toMatch(/\$\{kindBrief\(business/)
  })

  it('a bottle shop, a restaurant and a bakery get the skills their class gets', () => {
    expect(skillEnabledForIndustry('Inventory expert', 'liquor')).toBe(true)
    expect(skillEnabledForIndustry('Inventory expert', 'restaurant')).toBe(true)
    expect(skillEnabledForIndustry('Marketing strategist', 'bakery')).toBe(true)
    expect(skillEnabledForIndustry('Growth advisor', 'grocery')).toBe(true)
    // unchanged: universal skills, an unknown industry, a business the lists never named
    expect(skillEnabledForIndustry('Accountant', null)).toBe(true)
    expect(skillEnabledForIndustry('Inventory expert', null)).toBe(false)
    expect(skillEnabledForIndustry('Marketing strategist', 'tradie')).toBe(false)
    expect(skillEnabledForIndustry('Inventory expert', 'tradie')).toBe(true)
  })
})

describe('C-D5 — the cost to open with', () => {
  it('every kind has one: a short question for a chip, no figure in it, and the same thing as a fact for Aria', async () => {
    const { COST_FIRST, costQuestion, kindBrief } = await import('./business-kind'), { MAX_CHIP_CHARS } = await import('./ask/chip-text')
    for (const [kind, c] of Object.entries(COST_FIRST)) { expect(c.ask.length, kind).toBeLessThanOrEqual(MAX_CHIP_CHARS); expect(c.ask + c.start, kind).not.toMatch(/[\d$%]/); expect(kindBrief({ industry: kind }), kind).toContain(c.start) }
    expect(costQuestion({ industry: 'liquor' })).toBe('How much cash is sitting in slow stock?'); expect(costQuestion({ industry: null })).toBeNull(); expect(kindBrief({ industry: null })).not.toContain('the place to start')
  })
  it('it leads, after something still open, and takes the place of the general one', async () => {
    const { withCost, FALLBACK_SUGGESTIONS } = await import('./ask/suggestions')
    expect(withCost(FALLBACK_SUGGESTIONS, 'Cost?', null)).toEqual(['Cost?', ...FALLBACK_SUGGESTIONS.slice(1)]); expect(withCost(['How did "x" go?', 'a', 'b', 'c'], 'Cost?', 'How did "x" go?')).toEqual(['How did "x" go?', 'Cost?', 'a', 'b'])
    expect(withCost(['a'], null, null)).toEqual(['a'])
  })
})
