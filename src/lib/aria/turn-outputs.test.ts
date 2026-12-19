import { describe, it, expect } from 'vitest'
import {
  extractDeliverableIds, stripDeliverableSentinels, normaliseDownloads, isImageDownload,
  recoverStoredDownloads, cleanStoredAssistantContent, normaliseDeliverable,
} from './turn-outputs'

describe('ASK-PARITY-1 P1 — turn outputs', () => {
  const stored = "Here's your Top sellers this week:\n\n[DELIVERABLE:9f1c2d3e-0000-4000-8000-000000000001]"

  it('finds the deliverable id the deliverable lane writes into the stored text', () => {
    expect(extractDeliverableIds(stored)).toEqual(['9f1c2d3e-0000-4000-8000-000000000001'])
    expect(extractDeliverableIds('no sentinel')).toEqual([])
    expect(extractDeliverableIds('[DELIVERABLE:a] and [DELIVERABLE:a] [DELIVERABLE:b]')).toEqual(['a', 'b'])
  })

  it('strips the sentinel so it never prints raw', () => {
    expect(stripDeliverableSentinels(stored)).toBe("Here's your Top sellers this week:")
    expect(stripDeliverableSentinels(null)).toBe('')
  })

  it('keeps only downloads that have a URL', () => {
    const d = normaliseDownloads([
      { filename: 'sales.xlsx', download_url: 'https://x/sales.xlsx', rows: 12, format: 'xlsx' },
      { filename: 'nothing', download_url: '' },
      null,
      { download_url: 'https://x/poster.png?t=1' },
    ])
    expect(d).toEqual([
      { filename: 'sales.xlsx', download_url: 'https://x/sales.xlsx', rows: 12, format: 'xlsx' },
      { filename: 'poster.png', download_url: 'https://x/poster.png?t=1', rows: 0, format: 'png' },
    ])
    expect(normaliseDownloads('nope')).toEqual([])
  })

  it('shows posters as pictures and reports as files', () => {
    expect(isImageDownload({ format: 'png', filename: 'poster.png' })).toBe(true)
    expect(isImageDownload({ format: 'xlsx', filename: 'a.xlsx' })).toBe(false)
    expect(isImageDownload({ format: 'pdf', filename: 'a.pdf' })).toBe(false)
  })

  it('recovers a stored image link as a download when the row carried none', () => {
    const content = 'Done ![poster](https://abc.supabase.co/storage/v1/object/public/x/poster.png)'
    expect(recoverStoredDownloads('assistant', content, [])).toEqual([
      { filename: 'poster.png', download_url: 'https://abc.supabase.co/storage/v1/object/public/x/poster.png', rows: 0, format: 'png' },
    ])
    // stored downloads win; users never get recovery
    expect(recoverStoredDownloads('assistant', content, [{ filename: 'a.csv', download_url: 'https://x/a.csv', rows: 3, format: 'csv' }])).toHaveLength(1)
    expect(recoverStoredDownloads('user', content, [])).toEqual([])
  })

  it('cleans storage links and the sentinel out of a stored answer', () => {
    const c = cleanStoredAssistantContent(stored + '\n\n![p](https://abc.supabase.co/p.png)')
    expect(c).toBe("Here's your Top sellers this week:")
  })

  it('accepts a live deliverable and a stored task-output row alike', () => {
    expect(normaliseDeliverable({ id: 'd1', kind: 'dashboard', title: 'T', html: '<p>x</p>' }))
      .toEqual({ id: 'd1', kind: 'dashboard', title: 'T', html: '<p>x</p>' })
    expect(normaliseDeliverable({ id: 'd2', output_kind: 'trend', title: 'Trend', render_html: '<b/>' }))
      .toEqual({ id: 'd2', kind: 'trend', title: 'Trend', html: '<b/>' })
    expect(normaliseDeliverable({ title: 'no id' })).toBeNull()
  })
})
