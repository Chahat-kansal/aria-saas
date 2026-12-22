import { privateLinkMetadata } from '@/lib/public/metadata'

export const metadata = privateLinkMetadata('Counter tablet', 'Counter tablet setup.')

export default function Layout({ children }: { children: React.ReactNode }) { return children }
