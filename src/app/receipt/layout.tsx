import { privateLinkMetadata } from '@/lib/public/metadata'

export const metadata = privateLinkMetadata('Your receipt', 'Your digital receipt.')

export default function Layout({ children }: { children: React.ReactNode }) { return children }
