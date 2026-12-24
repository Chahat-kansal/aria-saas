import { redirect } from 'next/navigation'
/**
 * TEAM-5 — the till had its own roster page. It made a draft in one table, loaded and "published" another, and told the owner staff could see
 * a week they could not. There is one roster, on the Staff pages: drafting, editing and publishing are all there.
 */
export default function TillRosterPage() { redirect('/dashboard/staff/roster') }
