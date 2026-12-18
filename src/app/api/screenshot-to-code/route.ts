

import Anthropic from '@anthropic-ai/sdk';
import { NextResponse } from 'next/server';



import { createServerSupabaseClient } from '@/lib/supabase-server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'

// M21 — a screenshot (base64) plus its mime type and target framework. The handler keeps its own defaults.
const ScreenshotToCodeBody = z.object({
  imageBase64: z.string().nullish(),
  mimeType: z.string().nullish(),
  framework: z.string().nullish(),
}).passthrough()

export const maxDuration = 120;
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateBody(req, ScreenshotToCodeBody)
  if ('error' in parsed) return parsed.error
  const { imageBase64, mimeType = 'image/png', framework = 'html' } = parsed.data;

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (d: object) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(d)}\n\n`));
      try {
        const systemPrompt = `You are an expert UI developer. Analyze the provided screenshot and recreate it as pixel-perfect ${framework === 'html' ? 'HTML with Tailwind CSS' : 'React JSX with Tailwind'}.

Rules:
- Match colors, fonts, spacing, layout exactly
- Make it fully interactive where possible
- Use Tailwind CDN, no build step needed  
- Output ONE complete code block
- For images, use placeholder colors or gradients that match
- Wrap in \`\`\`${framework === 'html' ? 'html' : 'jsx'} ... \`\`\``;

        const claudeStream = await anthropic.messages.stream({
          model: 'claude-sonnet-4-6',
          max_tokens: 16000,
          system: systemPrompt,
          messages: [{
            role: 'user',
            content: [
              { type: 'image', source: { type: 'base64', media_type: mimeType as any, data: imageBase64 as string } },
              { type: 'text', text: `Recreate this UI as working ${framework} code. Make it pixel-perfect and fully functional.` }
            ]
          }]
        });

        for await (const chunk of claudeStream) {
          if (chunk.type === 'content_block_delta' && chunk.delta.type === 'text_delta') {
            send({ text: chunk.delta.text });
          }
        }
        send({ done: true });
      } catch (err: any) {
        send({ error: err.message });
      } finally {
        controller.close();
      }
    }
  });

  return new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' } });
}

export const POST = withErrorCapture('screenshot-to-code', _POST)
