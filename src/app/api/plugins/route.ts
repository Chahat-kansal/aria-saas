import { createServerSupabaseClient } from '@/lib/supabase-server';
import Anthropic from '@anthropic-ai/sdk';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { SYSTEM_APPEND_SEP } from '@/lib/security/url-guard';
import { z } from 'zod';
import { parseBody, zFlag } from '@/lib/api/validate';
import { resolveRequestedModelId, shapeRequestForModel } from '@/lib/ai/model-rules';

export const maxDuration = 120;

// M21 — one chat turn (message, conversation, model, web-search flag, optional system addendum). A bad body keeps the handler's own 'Invalid JSON' reply.
const PluginsChatBody = z.object({
  message: z.string().nullish(),
  conversationId: z.string().nullish(),
  model: z.string().nullish(),
  enableWebSearch: zFlag.nullish(),
  system: z.string().nullish(),
}).passthrough();

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const ARIA_SYSTEM = `You are Aria — a brilliant, friendly AI assistant built for real work.

You excel at:
- Writing, editing, and proofreading
- Coding in any language — you write clean, complete, working code
- Analysis, research, and problem-solving
- Brainstorming and creative tasks
- Explaining complex topics simply

Coding guidelines:
- Always write complete, working code — never truncate or use placeholders
- Include comments for complex logic
- Follow best practices for the language/framework
- If asked to fix code, explain what was wrong and what you fixed
- For HTML/CSS/JS, write self-contained files that work immediately

Response style:
- Be direct and concise — get to the point
- Use markdown formatting for clarity (code blocks, headers, lists)
- Match the user's tone — casual or formal
- If something is unclear, make a reasonable assumption and proceed rather than asking`;

const ALLOWED_MODELS = new Set([
  'claude-haiku-4-5-20251001',
  'claude-sonnet-4-6',
  'claude-opus-5-5', // MODEL-2 — was Opus 4.5 (retires 22 Jan 2027); the old id is mapped below
]);

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });

  const bodyParsed = await parseBody(req, PluginsChatBody);
  if (!bodyParsed.ok) return new Response(JSON.stringify({ error: 'Invalid JSON' }), { status: 400 });
  const body = bodyParsed.data;

  const { message, conversationId, model, enableWebSearch, system } = body;
  if (!message?.trim()) return new Response(JSON.stringify({ error: 'Message required' }), { status: 400 });

  const { data: business } = await supabase
    .from('businesses')
    .select('plan')
    .eq('user_id', user.id)
    .single();

  const plan = business?.plan ?? 'starter';
  const planModels = plan === 'pro'
    ? ['claude-haiku-4-5-20251001', 'claude-sonnet-4-6', 'claude-opus-5-5']
    : ['claude-haiku-4-5-20251001'];
  const requestedModel = resolveRequestedModelId(model);
  const safeModel = ALLOWED_MODELS.has(requestedModel) && planModels.includes(requestedModel) ? requestedModel : 'claude-haiku-4-5-20251001';
  const canSearch = plan === 'pro' && enableWebSearch;

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (data: object) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
      try {
        let convId = conversationId;
        let history: Array<{ role: string; content: string }> = [];

        if (convId) {
          const { data } = await supabase
            .from('conversations')
            .select('messages')
            .eq('id', convId)
            .eq('user_id', user.id)
            .single();
          if (data) history = (data.messages as any[]) || [];
        } else {
          const { data } = await supabase
            .from('conversations')
            .insert({ user_id: user.id, title: message.slice(0, 60), messages: [], aimodel: safeModel })
            .select('id')
            .single();
          convId = data?.id;
        }

        history.push({ role: 'user', content: message });

        // SEC-PROMPT-1 — a caller-supplied system string used to REPLACE ARIA_SYSTEM, which let
        // any authenticated user drop every guardrail (including the grounding rules) and drive
        // the tool set freely. It is now appended, capped, so customisation still works but the
        // base instructions are always present.
        const extra = (system ?? '').trim().slice(0, 2000);
        const systemPrompt = extra ? ARIA_SYSTEM + SYSTEM_APPEND_SEP + extra : ARIA_SYSTEM;
        const tools = canSearch ? [{ type: 'web_search_20250305' as const, name: 'web_search' }] : undefined;

        let fullReply = '';
        // BRAIN-0 — safeModel can be claude-opus-5-5; the body passes the 5.5 request rules first.
        const claudeStream = anthropic.messages.stream(shapeRequestForModel(safeModel, {
          model: safeModel,
          max_tokens: 8096,
          system: systemPrompt,
          messages: history.slice(-40) as any,
          ...(tools ? { tools } : {}),
        } as any));

        for await (const chunk of claudeStream) {
          if (chunk.type === 'content_block_delta' && chunk.delta.type === 'text_delta') {
            fullReply += chunk.delta.text;
            send({ text: chunk.delta.text });
          }
        }

        history.push({ role: 'assistant', content: fullReply });
        await supabase
          .from('conversations')
          .update({ messages: history, updated_at: new Date().toISOString() })
          .eq('id', convId);

        send({ done: true, conversationId: convId });
      } catch (err: any) {
        console.error('Plugins error:', err);
        send({ error: err.message || 'Something went wrong' });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' } });
}

export const POST = withErrorCapture('plugins', _POST)
