import { makeTurnResult } from '../pipeline/types'
import type { TurnInput } from '../pipeline/run-turn'
import type { TurnResult } from '../pipeline/types'
import { isPrivateTurn } from '@/lib/aria/privacy/turn-scope'
import { parseMemoryCommand, runMemoryCommand } from '@/lib/aria/memory/commands'
import { upsertConversation } from '../pipeline/turn-persistence'

/** GAPS-1 (H4) — runs beside the save-plan gate: before the classifiers and the spend gates, because it is free. */
export async function memoryCommandGate(input: TurnInput): Promise<TurnResult | null> {
  if (input.attachments.length > 0 || input.noticeRef) return null
  const cmd = parseMemoryCommand(input.message)
  if (!cmd) return null
  const response = await runMemoryCommand(cmd, input.bid, input.conversationId)
  let convId = input.conversationId
  // A private chat's own thread is only ever created by the private route; never start an ordinary one for it.
  if (convId || !isPrivateTurn()) {
    try { convId = await upsertConversation(input.bid, input.userId, input.conversationId, input.message, response, 'memory_command', undefined, undefined, input.branchIntent) }
    catch (e) { console.error('[aria/ask] memory command not stored in the chat:', (e as Error).message) }
  }
  return makeTurnResult('save_plan', { response, conversation_id: convId, intent: 'memory_command', action: null, cost_usd_cents: 0 })
}
