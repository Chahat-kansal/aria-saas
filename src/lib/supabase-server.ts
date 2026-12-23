import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { freshFetch } from '@/lib/supabase-fresh';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

// Server Component / Route Handler client — reads cookies for user session
// Only import this in server components and route handlers, never in client components.
export function createServerSupabaseClient() {
  const cookieStore = cookies();
  return createServerClient(supabaseUrl, supabaseAnonKey, {
    global: { fetch: freshFetch },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          try {
            cookieStore.set(name, value, options);
          } catch {
            // Server Component context — cookie writes are not allowed here.
            // Session refresh is handled by middleware for protected routes.
          }
        });
      },
    },
  });
}