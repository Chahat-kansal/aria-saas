import { privateLinkMetadata } from '@/lib/public/metadata'

export const metadata = privateLinkMetadata('Order here', 'Self-order screen.')

export default function Layout({ children }: { children: React.ReactNode }) { return children }
