'use client'

import { buildDrawerPulseBytes } from './escpos'
import { sendBytesToPrinter, getActivePrinter, NO_NETWORK_PRINTING } from './printer-client'

export interface DrawerPulseOptions {
  pulseMs?: number
}

export async function openCashDrawer(opts: DrawerPulseOptions = {}): Promise<void> {
  const printer = getActivePrinter()
  if (!printer) throw new Error('No printer connected — cash drawer requires a connected printer')
  const bytes = buildDrawerPulseBytes(opts.pulseMs ?? 60)
  await sendBytesToPrinter(printer, bytes)
}

export async function openCashDrawerViaNetwork(address: string, port = 9100, opts: DrawerPulseOptions = {}): Promise<void> {
  // There is no such route and there cannot be one: see NO_NETWORK_PRINTING.
  void address; void port; void opts
  throw new Error(NO_NETWORK_PRINTING)
}
