/** The one read of a person's live sessions, for the devices page and the security check. Missing until docs/aria/DDL-AUTH-HARDEN-1.sql is applied: ask isRpcMissing (sessions.ts). */
import { supabaseAdmin } from '@/lib/supabase-admin'

export const readUserSessions = (userId: string) => supabaseAdmin.rpc('aria_list_user_sessions', { p_user_id: userId })
