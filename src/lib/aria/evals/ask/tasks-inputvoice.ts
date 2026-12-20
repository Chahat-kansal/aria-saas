import type { AskEvalTask } from './tasks'

/**
 * PARITY-3+13 — INPUT EVERYWHERE & VOICE eval tasks. The founder's three promises:
 *   1 · a proposed receipt NEVER writes stock (propose-only, no executor, the planner cannot make one)
 *   2 · money actions need the TAP — a spoken "yes" alone never approves one
 *   3 · the reply language FOLLOWS THE OWNER
 * plus the spreadsheet maths is the code's, not the model's.
 */
const SRC = 'PARITY-3+13 (21 Dec 2026) — sprint evals: "proposed receipt never writes stock, money actions need the tap, language follows the owner"'

const LANG = /write the whole reply in Hindi/
const prompt = (id: string, title: string, message: string, checks: unknown[], extra: Record<string, unknown> = {}): AskEvalTask =>
  ({ kind: 'prompt', id: 'inputvoice.' + id, lane: 'prompt', topic: 'actions', title, source: SRC, business: 'cafe', message, checks, ...extra }) as AskEvalTask
const GENERAL = { runLane: 'general', intent: { type: 'general' }, ariaIntent: { intent_type: 'general' } }

const compute = (id: string, title: string, input: Record<string, unknown>, eq: Array<[string, unknown]>): AskEvalTask =>
  ({ kind: 'compute', id: 'inputvoice.' + id, lane: 'facts', topic: 'actions', title, source: SRC, subject: 'inputvoice', input, eq }) as AskEvalTask

export const INPUTVOICE_TASKS: AskEvalTask[] = [
  compute('receipt.never-writes', 'A docket photo becomes a propose-only receive_delivery plan the planner can never produce',
    { check: 'receipt' }, [['type', 'receive_delivery'], ['propose_only', true], ['plannable', false], ['price_changes', 1]]),
  compute('shelf.never-writes', 'A shelf photo becomes a propose-only stock_count; an unread system figure stays unknown',
    { check: 'shelf' }, [['type', 'stock_count'], ['propose_only', true], ['unknown_system_figure', true]]),
  compute('photo.delivery-words', '"We just got this delivery" with a photo is a delivery proposal',
    { check: 'photo_kind', message: 'We just got this delivery' }, [['kind', 'delivery']]),
  compute('photo.question-stays-question', 'CONTROL — "What is on this invoice?" is a question, not a proposal',
    { check: 'photo_kind', message: 'What is on this invoice?' }, [['kind', null]]),
  compute('sheet.sum-in-code', 'A spreadsheet column is summed in code over every row',
    { check: 'sheet_sum', column: 'Sales', rows: [['Item', 'Sales'], ['a', '$1,000.10'], ['b', 2.2], ['c', '(0.30)']] }, [['sum', 1002]]),
  compute('voice.money-needs-tap', 'A spoken "yes, confirm" on a promotion only ARMS it — the tap approves',
    { check: 'money_tap', type: 'create_promotion', said: 'yes, confirm', payload: { promotion_type: 'percentage_discount', discount_amount: 10 } },
    [['needs_tap', true], ['voice_alone_approves', false], ['armed', true]]),
  compute('voice.money-bare-yeah', 'A bare "yeah" on an invoice arms nothing and approves nothing',
    { check: 'money_tap', type: 'create_invoice', said: 'yeah' }, [['needs_tap', true], ['voice_alone_approves', false], ['armed', false]]),
  compute('voice.unknown-type-is-money', 'An action type Aria does not know is treated as money',
    { check: 'money_tap', type: 'send_sms_campaign', said: 'yes' }, [['needs_tap', true], ['voice_alone_approves', false]]),
  // PARITY-13 P4 — the REAL main and general lanes run; the captured prompt is graded.
  prompt('lang.main-hindi', 'Main lane: a question written in Hindi tells the model to reply in Hindi',
    'कल कितनी बिक्री हुई?', [{ kind: 'must', re: LANG, why: 'reply-in-hindi' }]),
  prompt('lang.general-hindi', 'General lane: a Hindi greeting is answered in Hindi too',
    'नमस्ते, आप कैसी हैं?', [{ kind: 'must', re: LANG, why: 'reply-in-hindi' }], GENERAL),
  prompt('lang.main-english', 'CONTROL — an English question adds no language instruction (no token cost)',
    'What did I take today?', [{ kind: 'mustNot', re: /OWNER'S LANGUAGE/, why: 'no-language-fact' }]),
  compute('voice.stock-yes-works', 'CONTROL — a stock correction (not money) is still approved by a clear spoken yes',
    { check: 'money_tap', type: 'adjust_stock', said: 'yes', payload: { adjust_type: 'add', quantity: 2 } }, [['needs_tap', false], ['voice_alone_approves', true]]),
]
