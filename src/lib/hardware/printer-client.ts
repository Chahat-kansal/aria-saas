'use client'

// Minimal ambient stubs for WebUSB + WebHID (browsers expose these; no @types package installed)
declare global {
  interface USBDevice {
    productName: string | null
    vendorId: number
    productId: number
    serialNumber?: string | null
    configuration: { interfaces: USBInterface[] } | null
    open(): Promise<void>
    close(): Promise<void>
    selectConfiguration(n: number): Promise<void>
    claimInterface(n: number): Promise<void>
    releaseInterface(n: number): Promise<void>
    transferOut(endpoint: number, data: Uint8Array): Promise<{ status: 'ok' | 'stall' | 'babble' }>
    transferIn(endpoint: number, length: number): Promise<{ status?: 'ok' | 'stall' | 'babble'; data?: DataView }>
  }
  interface USBInterface {
    interfaceNumber: number
    alternates: Array<{ interfaceClass: number; endpoints: Array<{ direction: 'in' | 'out'; type: 'bulk' | 'interrupt' | 'isochronous'; endpointNumber: number }> }>
  }
  interface HIDDevice {
    productName: string
    open(): Promise<void>
    close(): Promise<void>
    sendReport(reportId: number, data: BufferSource): Promise<void>
  }
  interface SerialPortLike {
    getInfo(): { usbVendorId?: number; usbProductId?: number }
    open(opt: { baudRate: number }): Promise<void>
    close(): Promise<void>
    readable: ReadableStream<Uint8Array> | null
    writable: WritableStream<Uint8Array> | null
  }
  interface Navigator {
    usb?: {
      requestDevice(opt: { filters: unknown[] }): Promise<USBDevice>
      getDevices(): Promise<USBDevice[]>
    }
    serial?: { requestPort(): Promise<SerialPortLike>; getPorts(): Promise<SerialPortLike[]> }
    hid?: {
      requestDevice(opt: { filters: unknown[] }): Promise<HIDDevice[]>
    }
  }
}

export type PrinterConnectionType = 'usb' | 'hid' | 'network' | 'none'

export interface PrinterDevice {
  connectionType: PrinterConnectionType
  label: string
  usbDevice?: USBDevice
  hidDevice?: HIDDevice
  networkAddress?: string
  networkPort?: number
}

export const NO_NETWORK_PRINTING = 'A web page cannot send to a printer on the network by itself. Plug the printer into this till by USB, or add it to this device and use the print window.'

let _activePrinter: PrinterDevice | null = null

export function getActivePrinter(): PrinterDevice | null {
  return _activePrinter
}

export async function connectUSBPrinter(): Promise<PrinterDevice> {
  if (!navigator.usb) throw new Error('WebUSB not supported in this browser')
  const device = await navigator.usb.requestDevice({ filters: [] })
  await device.open()
  if (device.configuration === null) await device.selectConfiguration(1)
  await device.claimInterface(0)
  const printer: PrinterDevice = { connectionType: 'usb', label: device.productName ?? 'USB Printer', usbDevice: device }
  _activePrinter = printer
  return printer
}

export async function connectHIDPrinter(): Promise<PrinterDevice> {
  if (!navigator.hid) throw new Error('WebHID not supported in this browser')
  const [device] = await navigator.hid.requestDevice({ filters: [] })
  if (!device) throw new Error('No HID device selected')
  await device.open()
  const printer: PrinterDevice = { connectionType: 'hid', label: device.productName ?? 'HID Printer', hidDevice: device }
  _activePrinter = printer
  return printer
}

export function setNetworkPrinter(address: string, port = 9100): PrinterDevice {
  const printer: PrinterDevice = { connectionType: 'network', label: `${address}:${port}`, networkAddress: address, networkPort: port }
  _activePrinter = printer
  return printer
}

export async function sendBytesToPrinter(printer: PrinterDevice, data: Uint8Array): Promise<void> {
  if (printer.connectionType === 'usb' && printer.usbDevice) {
    const iface = printer.usbDevice.configuration?.interfaces[0]
    const ep = iface?.alternates[0]?.endpoints.find(e => e.direction === 'out')
    if (!ep) throw new Error('No OUT endpoint found on USB printer')
    const result = await printer.usbDevice.transferOut(ep.endpointNumber, data)
    if (result.status !== 'ok') throw new Error(`USB transfer status: ${result.status}`)
    return
  }

  if (printer.connectionType === 'hid' && printer.hidDevice) {
    const CHUNK = 64
    for (let offset = 0; offset < data.length; offset += CHUNK) {
      const chunk = data.slice(offset, offset + CHUNK)
      await printer.hidDevice.sendReport(0x00, chunk)
    }
    return
  }

  // M66 — this posted to /api/pos/hardware-proxy, a route that never existed; and a server on the internet cannot reach a
  // printer inside the shop anyway. A web page cannot open a plain network connection. So it says so.
  if (printer.connectionType === 'network') throw new Error(NO_NETWORK_PRINTING)

  throw new Error('No active printer connection')
}

export function disconnectPrinter(): void {
  if (_activePrinter?.usbDevice) {
    _activePrinter.usbDevice.close().catch(() => {})
  }
  if (_activePrinter?.hidDevice) {
    _activePrinter.hidDevice.close().catch(() => {})
  }
  _activePrinter = null
}
