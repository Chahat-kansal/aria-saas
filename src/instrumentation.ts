export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    // M29 — before anything can call an AI company. See src/lib/ai/outbound.ts. Not in the edge gate (middleware): it opens every page and calls no AI.
    ;(await import('./lib/ai/outbound')).installOutbound()
    await import('../sentry.server.config')
  }
  if (process.env.NEXT_RUNTIME === 'edge') {
    await import('../sentry.edge.config')
  }
}

export const onRequestError = (await import('@sentry/nextjs')).captureRequestError
