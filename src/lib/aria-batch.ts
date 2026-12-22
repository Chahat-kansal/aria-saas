import { logger } from '@/lib/observability/logger'

interface BatchRequest {
  custom_id: string
  params: {
    model: string
    max_tokens: number
    system?: unknown
    messages: unknown[]
  }
}

const BATCH_HEADERS = {
  'x-api-key': process.env.ANTHROPIC_API_KEY!,
  'anthropic-version': '2023-06-01',
  'anthropic-beta': 'message-batches-2024-09-24',
  'Content-Type': 'application/json',
}

export async function submitBatch(requests: BatchRequest[]): Promise<string> {
  logger.info('anthropic batch submit', { count: requests.length })
  const res = await fetch('https://api.anthropic.com/v1/messages/batches', {
    method: 'POST',
    headers: BATCH_HEADERS,
    body: JSON.stringify({ requests }),
    signal: AbortSignal.timeout(30_000),
  })
  const data = await res.json() as { id?: string; error?: { message: string } }
  if (!res.ok) {
    logger.error('anthropic batch submit failed', { error: data.error?.message, count: requests.length })
    throw new Error(data.error?.message ?? 'Batch submit failed')
  }
  logger.info('anthropic batch submitted', { batchId: data.id, count: requests.length })
  return data.id!
}

export async function pollBatchResults(batchId: string): Promise<unknown[] | null> {
  const res = await fetch(`https://api.anthropic.com/v1/messages/batches/${batchId}`, {
    headers: {
      'x-api-key': process.env.ANTHROPIC_API_KEY!,
      'anthropic-version': '2023-06-01',
      'anthropic-beta': 'message-batches-2024-09-24',
    },
    signal: AbortSignal.timeout(15_000),
  })
  const data = await res.json() as { processing_status?: string; results_url?: string }
  // The provider keeps results for 29 days. After that (or for an id it no longer knows) there is nothing to
  // fetch, ever: answer "no results" so the job can be closed. This used to fetch('undefined'), throw, and take
  // the rest of the nightly poll with it.
  if (res.status === 404) return []
  if (!res.ok) throw new Error(`batch ${batchId} status read failed: HTTP ${res.status}`)
  if (data.processing_status !== 'ended') return null
  if (!data.results_url) return []

  const resultsRes = await fetch(data.results_url, {
    headers: {
      'x-api-key': process.env.ANTHROPIC_API_KEY!,
      'anthropic-version': '2023-06-01',
    },
    signal: AbortSignal.timeout(30_000),
  })
  if (!resultsRes.ok) throw new Error(`batch ${batchId} results read failed: HTTP ${resultsRes.status}`)
  const text = await resultsRes.text()
  return text.split('\n').filter(Boolean).map(line => JSON.parse(line))
}
