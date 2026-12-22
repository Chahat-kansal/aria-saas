import { privateLinkMetadata } from '@/lib/public/metadata'

export const metadata = privateLinkMetadata('Customer screen', 'Customer screen.')

export default function Layout({ children }: { children: React.ReactNode }) { return children }
