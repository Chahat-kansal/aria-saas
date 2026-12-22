import { privateLinkMetadata } from '@/lib/public/metadata'

export const metadata = privateLinkMetadata('Order pickup screen', 'Orders being made and ready to collect.')

export default function Layout({ children }: { children: React.ReactNode }) { return children }
