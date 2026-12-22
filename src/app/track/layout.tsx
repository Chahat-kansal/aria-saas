import { privateLinkMetadata } from '@/lib/public/metadata'

export const metadata = privateLinkMetadata('Track your parcel', 'See where your parcel is.')

export default function Layout({ children }: { children: React.ReactNode }) { return children }
