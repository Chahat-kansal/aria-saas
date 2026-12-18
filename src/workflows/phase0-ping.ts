// WF-PHASE0 — proof workflow for Vercel Workflows on Aria's stack (docs/aria/DURABLE-ENGINE-DECISION.md).
// step → sleep('5s') → step. No business data, no DB, no messages, no LLM. Each step only logs and
// returns a timestamp, so a completed run proves: the SWC directive transform ran under Aria's webpack
// + Sentry config, the hosted world dispatched both steps, and a durable sleep resumed.
import { sleep } from 'workflow'

async function pingStep(label: string) {
  'use step'
  const at = new Date().toISOString()
  console.log(`[wf-phase0] step ${label} at ${at}`)
  return { label, at }
}

export async function phase0Ping(tag: string) {
  'use workflow'
  const first = await pingStep(`${tag}:before-sleep`)
  await sleep('5s')
  const second = await pingStep(`${tag}:after-sleep`)
  return { first, second }
}
