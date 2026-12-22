import { privateLinkMetadata } from '@/lib/public/metadata'

export const metadata = privateLinkMetadata('Shared by your business contact', 'A read-only page shared with you.')

export default function Layout({ children }: { children: React.ReactNode }) { return children }
