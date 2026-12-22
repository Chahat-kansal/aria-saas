import { customerPageMetadata } from '@/lib/public/metadata'

export const metadata = customerPageMetadata({ title: 'Aria Rewards', description: 'One login for your rewards at every Aria venue.', path: '/loyalty' })

export default function LoyaltyLayout({ children }: { children: React.ReactNode }) { return children }
