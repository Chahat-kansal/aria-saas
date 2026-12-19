import { createServerSupabaseClient } from '@/lib/supabase-server';
import Anthropic from '@anthropic-ai/sdk';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { resolveRequestedModelId, shapeRequestForModel } from '@/lib/ai/model-rules'

// M21 — what to build, and the project so far when the ask is a change to it. The handler keeps its
// own 'Prompt required'. Inside `existingProject`, `files` is required: the handler maps over it with no guard.
const GenerateProjectBody = z.object({
  prompt: z.string().nullish(),
  model: z.string().nullish(),
  existingProject: z.object({
    name: z.unknown(),
    files: z.array(z.unknown()),
  }).passthrough().nullish(),
}).passthrough()

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const MULTIFILE_SYSTEM = `You are Aria Project Builder — an expert full-stack developer who generates complete multi-file projects.

When asked to build a project, respond with a structured JSON object containing all project files.

ALWAYS respond with this exact format and nothing else:
{
  "name": "Project Name",
  "description": "Brief description",
  "framework": "react|html|nextjs|vue|node",
  "files": [
    {
      "name": "filename.ext",
      "path": "/filename.ext",
      "language": "html|css|javascript|typescript|jsx|tsx|json|python|markdown",
      "content": "complete file content here"
    }
  ],
  "instructions": "How to run this project in 2-3 sentences"
}

Rules:
- Write COMPLETE, fully working code — no placeholders, no TODOs
- Include ALL files needed (HTML, CSS, JS, package.json, README etc.)
- Make UIs beautiful — proper styling, colors, hover states, responsive
- For React projects: include package.json, src/App.jsx, src/index.css, index.html
- For Node projects: include package.json, index.js/server.js, README.md
- For HTML projects: include index.html (with inline or separate CSS/JS)
- Maximum 20 files per project
- Each file content must be a complete, valid file
- Use Tailwind CDN for HTML projects when styling is needed
- Use modern ES6+ JavaScript

Common project structures:
- React App: index.html, package.json, src/App.jsx, src/main.jsx, src/index.css
- Landing Page: index.html, style.css, script.js
- Node API: package.json, server.js, routes/api.js, .env.example, README.md
- Dashboard: index.html, css/style.css, js/main.js, js/charts.js`;

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });

  const parsed = await validateBody(req, GenerateProjectBody);
  if ('error' in parsed) return parsed.error;
  const { prompt, model, existingProject } = parsed.data;
  if (!prompt?.trim()) return new Response(JSON.stringify({ error: 'Prompt required' }), { status: 400 });

  // MODEL-2 — Opus is claude-opus-5-5 now; an old Opus 4.5 id is mapped to it, not demoted.
  const requestedModel = resolveRequestedModelId(model);
  const safeModel = ['claude-sonnet-4-6', 'claude-opus-5-5'].includes(requestedModel)
    ? requestedModel : 'claude-sonnet-4-6';

  const messages: any[] = [];

  if (existingProject) {
    const fileList = existingProject.files.map((f: any) => `${f.path}: ${f.content.slice(0, 200)}...`).join('\n');
    messages.push({
      role: 'user',
      content: `I have an existing project called "${existingProject.name}" with these files:\n${fileList}\n\nPlease ${prompt}. Return the complete updated project JSON.`,
    });
  } else {
    messages.push({ role: 'user', content: prompt });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let fullReply = '';
      try {
        // BRAIN-0 — safeModel can be claude-opus-5-5; the body passes the 5.5 request rules first.
        const claudeStream = anthropic.messages.stream(shapeRequestForModel(safeModel, {
          model: safeModel,
          max_tokens: 8192,
          system: MULTIFILE_SYSTEM,
          messages,
        }));

        for await (const chunk of claudeStream) {
          if (chunk.type === 'content_block_delta' && chunk.delta.type === 'text_delta') {
            fullReply += chunk.delta.text;
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ text: chunk.delta.text })}\n\n`));
          }
        }

        let project = null;
        try {
          const jsonMatch = fullReply.match(/\{[\s\S]*\}/);
          if (jsonMatch) project = JSON.parse(jsonMatch[0]);
        } catch {
          project = null;
        }

        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ done: true, project })}\n\n`));
      } catch (err: any) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: err.message })}\n\n`));
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' },
  });
}

export const POST = withErrorCapture('project/generate', _POST)
