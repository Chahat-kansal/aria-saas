'use client'
import ReportLibrary from '@/components/reports/ReportLibrary'

/** M265 — every report in one list, for the dashboard. The till has the same list under /pos/reports. */
export default function ReportsPage() {
  return (
    <div style={{ padding: '20px 16px 48px', maxWidth: 1100, color: 'var(--text-primary)' }}>
      <h1 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 4px' }}>Reports</h1>
      <p style={{ fontSize: 14, color: 'var(--text-secondary)', margin: '0 0 18px', lineHeight: 1.5 }}>Every report in one place: sales, the till, your team, stock, and what Ask Aria made for you.</p>
      <ReportLibrary />
    </div>
  )
}
