import type { Metadata } from 'next'

/** TILL-NEXT — a copy of the till in the new design, for comparing against /pos/terminal. Same data, same sales. */
export const metadata: Metadata = { title: 'Till (new design)', robots: { index: false } }

export default function TillNextLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
