import { createServerSupabaseClient } from '@/lib/supabase-server';
import Anthropic from '@anthropic-ai/sdk';
import { ARIA_SYSTEM, ARIA_TOOLS, runAriaTool } from '@/lib/claudeTools';
import { browserClose } from '@/lib/browser';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { SYSTEM_APPEND_SEP } from '@/lib/security/url-guard';
import { z } from 'zod'
import { parseBody } from '@/lib/api/validate'
import { resolveRequestedModelId, shapeRequestForModel } from '@/lib/ai/model-rules'

// M21 — one chat turn: the message, optional conversation, model and extra system text. The handler keeps its own messages.
const ChatBody = z.object({
  message: z.string().nullish(),
  conversationId: z.string().nullish(),
  model: z.string().nullish(),
  system: z.string().nullish(),
}).passthrough()

export const maxDuration = 120;

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const ALLOWED_MODELS = new Set([
  'claude-haiku-4-5-20251001',
  'claude-sonnet-4-6',
  'claude-opus-5-5', // MODEL-2 — was Opus 4.5 (retires 22 Jan 2027); the old id still arrives from stored conversations and is mapped below
]);

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });

  // An unreadable body has always been answered with this 400; a mis-shaped body gets the same answer.
  const parsed = await parseBody(req, ChatBody);
  if (!parsed.ok) return new Response(JSON.stringify({ error: 'Invalid JSON' }), { status: 400 });
  const body = parsed.data;

  const { message, conversationId, model, system } = body;
  if (!message?.trim()) return new Response(JSON.stringify({ error: 'Message required' }), { status: 400 });

  const requestedModel = resolveRequestedModelId(model);
  const safeModel = ALLOWED_MODELS.has(requestedModel) ? requestedModel : 'claude-haiku-4-5-20251001';

  // LIVE-REPAIR-4 C2 — a named conversation that cannot be read, or is not this user's, is answered
  // before streaming starts: 500 for a failed read, 404 for no such conversation (it used to be
  // silently replaced by a new one).
  let existingConversation: { id: string; messages: Array<{ role: string; content: string }> } | null = null;
  if (conversationId) {
    const { data, error } = await supabase
      .from('conversations')
      .select('*')
      .eq('id', conversationId)
      .eq('user_id', user.id)
      .maybeSingle();
    if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500 });
    if (!data) return new Response(JSON.stringify({ error: 'Conversation not found' }), { status: 404 });
    existingConversation = data;
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (data: object) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
      const openedSessions = new Set<string>();

      try {
        // Load or create conversation
        let conversation: { id: string; messages: Array<{ role: string; content: string }> } | null = existingConversation;

        if (!conversation) {
          const { data, error: insertError } = await supabase
            .from('conversations')
            .insert({ user_id: user.id, title: message.slice(0, 60), messages: [], aimodel: safeModel })
            .select()
            .single();
          if (insertError) throw new Error(insertError.message);
          conversation = data;
        }

        if (!conversation) throw new Error('Failed to create conversation');

        const messages = [...((conversation.messages as Array<{ role: string; content: string }>) || [])];
        messages.push({ role: 'user', content: message });

        const history = messages.slice(-20);
        // SEC-PROMPT-1 — a caller-supplied system string used to REPLACE ARIA_SYSTEM, which let
        // any authenticated user drop every guardrail (including the grounding rules) and drive
        // the tool set freely. It is now appended, capped, so customisation still works but the
        // base instructions are always present.
        const extra = (system ?? '').trim().slice(0, 2000);
        const systemPrompt = extra ? ARIA_SYSTEM + SYSTEM_APPEND_SEP + extra : ARIA_SYSTEM;

        const tools: any[] = [
          { type: 'web_search_20250305' as const, name: 'web_search' },
          ...ARIA_TOOLS.filter(t => !('type' in t) || t.type !== 'web_search_20250305'),
        ];

        let loopMessages: any[] = [...history];
        let fullReply = '';

        for (let step = 0; step < 8; step++) {
          // BRAIN-0 — safeModel can be claude-opus-5-5; the body passes the 5.5 request rules first
          // (unchanged object for every 4.x model).
          const response = await anthropic.messages.create(shapeRequestForModel(safeModel, {
            model: safeModel,
            max_tokens: 4096,
            system: systemPrompt,
            messages: loopMessages,
            tools,
          } as any));

          const content = response.content || [];
          loopMessages.push({ role: 'assistant', content });

          let usedTool = false;
          for (const block of content) {
            if (block.type === 'text') { fullReply += block.text; send({ text: block.text }); }
            if (block.type === 'tool_use') {
              usedTool = true;
              try {
                const result = await runAriaTool(block.name, block.input || {});
                if (result && typeof result === 'object' && 'sessionId' in result) openedSessions.add((result as any).sessionId);
                loopMessages.push({ role: 'user', content: [{ type: 'tool_result', tool_use_id: block.id, content: JSON.stringify(result) }] });
                send({ tool: block.name, toolResult: result });
              } catch (err: any) {
                loopMessages.push({ role: 'user', content: [{ type: 'tool_result', tool_use_id: block.id, content: JSON.stringify({ error: err.message }) }] });
              }
            }
          }
          if (!usedTool) break;
        }

        messages.push({ role: 'assistant', content: fullReply });
        const { error: saveError } = await supabase.from('conversations').update({ messages, updated_at: new Date().toISOString() }).eq('id', conversation.id);
        // The reply was generated and streamed; say it was not saved rather than pretend it was.
        if (saveError) send({ error: `Reply not saved: ${saveError.message}` });

        for (const sid of openedSessions) await browserClose(sid).catch(() => {});
        send({ done: true, conversationId: conversation.id });
      } catch (err: any) {
        send({ error: err.message || 'Something went wrong' });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' },
  });
}

export const POST = withErrorCapture('chat', _POST)
