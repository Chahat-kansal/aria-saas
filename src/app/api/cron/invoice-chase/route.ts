export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300
/** MS-MONEY (M109) — once a day at 01:00 UTC, which is between 9 am and 1 pm everywhere in Australia. Only businesses whose owner turned it on. */
import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { runChase } from '@/lib/invoices/chase-store'

async function _GET(req: Request) { return verifyCronAuth(req) ?? NextResponse.json({ ok: true, ...(await runChase()) }) }
export const GET = withErrorCapture('cron/invoice-chase', _GET)
