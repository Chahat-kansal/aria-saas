export async function register() {
  // M29 — before anything can call an AI company. See src/lib/ai/outbound.ts.
  ;(await import('./lib/ai/outbound')).installOutbound()
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await import('../sentry.server.config')
  }
  if (process.env.NEXT_RUNTIME === 'edge') {
    await import('../sentry.edge.config')
  }
}

export const onRequestError = (await import('@sentry/nextjs')).captureRequestError
