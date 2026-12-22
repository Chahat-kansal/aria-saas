import { privateLinkMetadata } from '@/lib/public/metadata'

export const metadata = privateLinkMetadata('Your invoice', 'See your invoice, sign it or say it is paid.')

export default function Layout({ children }: { children: React.ReactNode }) { return children }
