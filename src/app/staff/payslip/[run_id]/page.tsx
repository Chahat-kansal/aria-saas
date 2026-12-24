import { redirect } from 'next/navigation'
/** TEAM-5 — an older pay slip page that nothing linked to and that could not read the business's details. The pay slips are printed from here. */
export default async function OldPayslipPage({ params }: { params: Promise<{ run_id: string }> | { run_id: string } }) {
  const { run_id } = await params
  redirect(`/print/payslip/${encodeURIComponent(run_id)}`)
}
