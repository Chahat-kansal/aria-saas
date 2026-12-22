import { privateLinkMetadata } from '@/lib/public/metadata'

export const metadata = privateLinkMetadata('Your booking', 'Cancel or change your booking.')

export default function CancelLayout({ children }: { children: React.ReactNode }) { return children }
