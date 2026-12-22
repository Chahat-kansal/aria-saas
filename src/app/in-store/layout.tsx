import { privateLinkMetadata } from '@/lib/public/metadata'

export const metadata = privateLinkMetadata('Ask in store', 'Ask a question or scan as you shop.')

export default function Layout({ children }: { children: React.ReactNode }) { return children }
