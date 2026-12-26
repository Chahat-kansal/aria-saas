import { redirect } from 'next/navigation'
/** TEAM-5 — an older pay slip address. TEAM-8: it sent staff to the owner's print page, which refused them. It opens the person's own pay slips, at that pay. */
export default async function OldPayslipPage({ params }: { params: Promise<{ run_id: string }> | { run_id: string } }) {
  const { run_id } = await params
  redirect(`/staff/payslips?run=${encodeURIComponent(run_id)}`)
}
