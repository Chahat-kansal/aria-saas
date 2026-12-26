import { begin } from './begin'

/** M24 — does the engine work on this deployment? Two steps, no database, nobody told. Started by /api/cron/durable-check. */
export async function durableCheckWorkflow(label: string): Promise<{ label: string; at: string }> {
  'use workflow'
  await begin()
  return { label, at: await lookAtTheClock() }
}

async function lookAtTheClock(): Promise<string> {
  'use step'
  return new Date().toISOString()
}
