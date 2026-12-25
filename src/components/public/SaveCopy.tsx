'use client'
/** EXTERNAL-LINKS — a customer keeps an invoice, a quote or a receipt: the phone's own print sheet saves it as a PDF. */
export function SaveCopy() {
  return (
    <div className="no-print" style={{ textAlign: 'center', padding: '16px 0 4px' }}>
      <style>{'@media print { .no-print { display: none !important } }'}</style>
      <button onClick={() => window.print()} style={{ minHeight: 44, padding: '0 22px', borderRadius: 10, border: '1px solid #b9c7bf', background: '#fff', color: '#1a2e22', fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>Save or print</button>
    </div>
  )
}
