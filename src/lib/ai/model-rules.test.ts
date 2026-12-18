import { describe, it, expect } from 'vitest'
import {
  shapeRequestForModel, resolveCheapModelId, resolveRequestedModelId, textOfContent,
  OPUS_MODEL_ID, HAIKU_45_MODEL_ID, HAIKU_55_MODEL_ID,
} from './model-rules'

// MODEL-2 (19 Dec 2026). The rules under test were read that day from Anthropic's Opus 5.5, Sonnet 5.5
// and Haiku 5.5 migration guides — see the header of model-rules.ts for the URLs.

const legacyBody = {
  model: 'x', max_tokens: 3000, temperature: 0.2, top_p: 0.9, top_k: 40,
  thinking: { type: 'enabled', budget_tokens: 2000 },
  tool_choice: { type: 'tool', name: 'generate_image' },
  messages: [{ role: 'user', content: 'hi' }],
}

describe('MODEL-2 · shapeRequestForModel', () => {
  it('a 4.x model gets the SAME object back — production requests are untouched', () => {
    expect(shapeRequestForModel(HAIKU_45_MODEL_ID, legacyBody)).toBe(legacyBody)
    expect(shapeRequestForModel('claude-sonnet-4-6', legacyBody)).toBe(legacyBody)
  })

  it('Opus 5.5: sampling params and enabled-thinking removed, forced tool_choice becomes auto', () => {
    const out = shapeRequestForModel(OPUS_MODEL_ID, legacyBody) as Record<string, unknown>
    expect(out.temperature).toBeUndefined()
    expect(out.top_p).toBeUndefined()
    expect(out.top_k).toBeUndefined()
    expect(out.thinking).toBeUndefined()
    expect(out.tool_choice).toEqual({ type: 'auto' })
    expect(out.max_tokens).toBe(3000)
    expect(out.messages).toBe(legacyBody.messages)
    // the caller's object is not mutated
    expect(legacyBody.temperature).toBe(0.2)
  })

  it('Sonnet 5.5 follows the same rules as Opus 5.5', () => {
    const out = shapeRequestForModel('claude-sonnet-5-5', legacyBody) as Record<string, unknown>
    expect(out.temperature).toBeUndefined()
    expect(out.tool_choice).toEqual({ type: 'auto' })
  })

  it('Haiku 5.5 KEEPS a forced tool_choice (the guide says it is accepted) but loses sampling + enabled thinking', () => {
    const out = shapeRequestForModel(HAIKU_55_MODEL_ID, legacyBody) as Record<string, unknown>
    expect(out.tool_choice).toEqual({ type: 'tool', name: 'generate_image' })
    expect(out.temperature).toBeUndefined()
    expect(out.thinking).toBeUndefined()
  })

  it('disabled thinking is removed too (it 400s on 5.5); adaptive is left alone', () => {
    expect((shapeRequestForModel(OPUS_MODEL_ID, { thinking: { type: 'disabled' } }) as Record<string, unknown>).thinking).toBeUndefined()
    expect((shapeRequestForModel(OPUS_MODEL_ID, { thinking: { type: 'adaptive' } }) as Record<string, unknown>).thinking).toEqual({ type: 'adaptive' })
  })
})

describe('MODEL-2 · the cheap-tier switch', () => {
  it('defaults to Haiku 4.5 — production does not move without the env var', () => {
    expect(resolveCheapModelId({})).toBe(HAIKU_45_MODEL_ID)
    expect(resolveCheapModelId({ ARIA_CHEAP_MODEL: '' })).toBe(HAIKU_45_MODEL_ID)
  })
  it('ARIA_CHEAP_MODEL=claude-haiku-5-5 selects Haiku 5.5', () => {
    expect(resolveCheapModelId({ ARIA_CHEAP_MODEL: 'claude-haiku-5-5' })).toBe(HAIKU_55_MODEL_ID)
  })
  it('an unrecognised value falls back rather than being sent (a typo must not become a 404)', () => {
    expect(resolveCheapModelId({ ARIA_CHEAP_MODEL: 'claude-haiku-5' })).toBe(HAIKU_45_MODEL_ID)
  })
})

describe('MODEL-2 · ids a client may still send', () => {
  it('a stored Opus 4.5 id resolves to Opus 5.5', () => {
    expect(resolveRequestedModelId('claude-opus-4-5-20251101')).toBe('claude-opus-5-5')
  })
  it('every other id passes through unchanged', () => {
    expect(resolveRequestedModelId('claude-sonnet-4-6')).toBe('claude-sonnet-4-6')
    expect(resolveRequestedModelId(null)).toBe('')
  })
})

describe('MODEL-2 · text is read by type', () => {
  it('a reply that starts with a thinking block still yields its text', () => {
    const content = [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'text', text: 'Answer.' }]
    expect(textOfContent(content)).toBe('Answer.')
  })
  it('no text block → empty string, never "undefined"', () => {
    expect(textOfContent([{ type: 'thinking', thinking: '', signature: 's' }])).toBe('')
    expect(textOfContent(undefined)).toBe('')
  })
})
