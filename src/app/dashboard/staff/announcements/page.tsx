import { redirect } from 'next/navigation'
/** TEAM-5 — notices are written and listed on Messages now, beside every other way of telling the team something. */
export default function AnnouncementsPage() { redirect('/dashboard/staff/messages?to=pin') }
