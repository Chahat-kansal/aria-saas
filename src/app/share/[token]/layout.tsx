import { privateLinkMetadata } from '@/lib/public/metadata'

export const metadata = privateLinkMetadata('Shared from Aria', 'A conversation shared with you.')

export default function Layout({ children }: { children: React.ReactNode }) { return children }
