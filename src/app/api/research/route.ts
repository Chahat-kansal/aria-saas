import { createServerSupabaseClient } from '@/lib/supabase-server';
import Anthropic from '@anthropic-ai/sdk';
import { ARIA_SYSTEM, ARIA_TOOLS, runAriaTool } from '@/lib/claudeTools';
import { browserClose } from '@/lib/browser';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod';
import { parseBody } from '@/lib/api/validate';
import { resolveRequestedModelId, shapeRequestForModel } from '@/lib/ai/model-rules';

export const maxDuration = 120;

// M21 — a research question and an optional model choice. The handler keeps its own messages and model allow-list.
const ResearchBody = z.object({
  message: z.string().nullish(),
  model: z.string().nullish(),
}).passthrough();

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
  }

  const bodyParsed = await parseBody(req, ResearchBody);
  if (!bodyParsed.ok) {
    return new Response(JSON.stringify({ error: 'Invalid JSON' }), { status: 400 });
  }
  const body = bodyParsed.data;

  const { message, model } = body;
  if (!message?.trim()) {
    return new Response(JSON.stringify({ error: 'Message required' }), { status: 400 });
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (data: object) =>
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));

      const openedSessions = new Set<string>();

      try {
        let loopMessages: any[] = [
          {
            role: 'user',
            content: message,
          },
        ];

        // MODEL-2 — Opus is claude-opus-5-5 now; an old Opus 4.5 id is mapped to it, not demoted.
        const requestedModel = resolveRequestedModelId(model);
        const safeModel =
          requestedModel &&
          [
            'claude-haiku-4-5-20251001',
            'claude-sonnet-4-6',
            'claude-opus-5-5',
          ].includes(requestedModel)
            ? requestedModel
            : 'claude-sonnet-4-6';

        for (let step = 0; step < 8; step++) {
          // BRAIN-0 — safeModel can be claude-opus-5-5; the body passes the 5.5 request rules first
          // (unchanged object for every 4.x model, so Haiku 4.5 / Sonnet 4.6 requests are untouched).
          const response = await anthropic.messages.create(shapeRequestForModel(safeModel, {
            model: safeModel,
            max_tokens: 4096,
            system: ARIA_SYSTEM,
            messages: loopMessages,
            tools: ARIA_TOOLS as any,
          } as any));

          const assistantContent = response.content || [];

          loopMessages.push({
            role: 'assistant',
            content: assistantContent,
          });

          let usedTool = false;

          for (const block of assistantContent) {
            if (block.type === 'text') {
              send({ text: block.text });
            }

            if (block.type === 'tool_use') {
              usedTool = true;

              try {
                const result = await runAriaTool(block.name, block.input || {});

                if (result && typeof result === 'object' && 'sessionId' in result && (result as any).sessionId) {
                  openedSessions.add((result as any).sessionId);
                }

                loopMessages.push({
                  role: 'user',
                  content: [
                    {
                      type: 'tool_result',
                      tool_use_id: block.id,
                      content: JSON.stringify(result),
                    },
                  ],
                });

                send({
                  tool: block.name,
                  toolResult: result,
                });
              } catch (toolErr: any) {
                loopMessages.push({
                  role: 'user',
                  content: [
                    {
                      type: 'tool_result',
                      tool_use_id: block.id,
                      content: JSON.stringify({
                        error: toolErr.message || 'Tool failed',
                      }),
                    },
                  ],
                });

                send({
                  tool: block.name,
                  error: toolErr.message || 'Tool failed',
                });
              }
            }
          }

          if (!usedTool) {
            send({ done: true });
            break;
          }
        }

        for (const sessionId of openedSessions) {
          await browserClose(sessionId).catch(() => {});
        }
      } catch (err: any) {
        console.error('Research route error:', err);
        send({ error: err.message || 'Something went wrong' });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
  });
}

export const POST = withErrorCapture('research', _POST)
