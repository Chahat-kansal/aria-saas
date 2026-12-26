import { Suspense } from 'react'
import { cookies } from 'next/headers'
import { Home, HomeWaiting } from '@/components/staff-app/Home'
import { firstAnswer } from '@/lib/staff/first-answer'

export const dynamic = 'force-dynamic'
/** The frame goes out at once; the person's shift follows in the same answer as soon as the database has given it. */
export default function FirstHome() { return <Suspense fallback={<HomeWaiting />}><Answer /></Suspense> }
async function Answer() { return <Home first={await firstAnswer(cookies().getAll())} /> }
