import { createServerSupabaseClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zId, validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ id: z.string().optional() }).passthrough()

// M21 — a new project as the project builder sends it. The handler keeps its own 'Project name required'.
const CreateProjectBody = z.object({
  name: z.string().nullish(),
  description: z.string().nullish(),
  files: z.array(z.unknown()).nullish(),
  framework: z.string().nullish(),
}).passthrough()

// M21 — changes to a saved project. The handler keeps its own 'Project ID required'.
const UpdateProjectBody = z.object({
  id: zId.nullish(),
  name: z.string().nullish(),
  description: z.string().nullish(),
  files: z.array(z.unknown()).nullish(),
  framework: z.string().nullish(),
}).passthrough()

// M21 — which of the user's own projects to remove.
const DeleteProjectBody = z.object({
  id: zId.nullish(),
}).passthrough()

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const id = searchParams.get('id');

  if (id) {
    const { data, error } = await supabase
      .from('projects')
      .select('*')
      .eq('id', id)
      .eq('user_id', user.id)
      .single();
    if (error || !data) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    return NextResponse.json(data);
  }

  const { data } = await supabase
    .from('projects')
    .select('id,name,description,framework,updated_at,files')
    .eq('user_id', user.id)
    .order('updated_at', { ascending: false });

  return NextResponse.json(data || []);
}

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateBody(req, CreateProjectBody);
  if ('error' in parsed) return parsed.error;
  const { name, description, files, framework } = parsed.data;
  if (!name?.trim()) return NextResponse.json({ error: 'Project name required' }, { status: 400 });

  const { data, error } = await supabase
    .from('projects')
    .insert({ user_id: user.id, name: name.trim().slice(0, 100), description: description?.slice(0, 500) || '', files: files || [], framework: framework || 'html' })
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json(data, { status: 201 });
}

async function _PUT(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateBody(req, UpdateProjectBody);
  if ('error' in parsed) return parsed.error;
  const { id, name, description, files, framework } = parsed.data;
  if (!id) return NextResponse.json({ error: 'Project ID required' }, { status: 400 });

  const { data, error } = await supabase
    .from('projects')
    .update({ name, description, files, framework, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', user.id)
    .select()
    .single();

  if (error || !data) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(data);
}

async function _DELETE(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const parsed = await validateBody(req, DeleteProjectBody);
  if ('error' in parsed) return parsed.error;
  const { id } = parsed.data;
  const { error } = await supabase.from('projects').delete().eq('id', id).eq('user_id', user.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true });
}

export const GET = withErrorCapture('project', _GET)
export const POST = withErrorCapture('project', _POST)
export const PUT = withErrorCapture('project', _PUT)
export const DELETE = withErrorCapture('project', _DELETE)
