/** MS-BOOK — does this shop have trade accounts, or booking deposits? Told to the till with its settings, so a shop with neither never asks about them. Server only. */
import { loadAccounts } from '@/lib/accounts/ledger'
import { loadDeposits } from '@/lib/bookings/deposit-store'

export async function tillExtras(bid: string): Promise<{ accounts?: true; deposits?: true } | null> {
  const [a, d] = await Promise.all([loadAccounts(bid), loadDeposits(bid)])
  const accounts = Object.values(a.accounts).some(x => x.on), deposits = d.mode !== 'off' || Object.values(d.deposits).some(x => x.state === 'paid')
  return accounts || deposits ? { ...(accounts ? { accounts: true as const } : {}), ...(deposits ? { deposits: true as const } : {}) } : null
}
