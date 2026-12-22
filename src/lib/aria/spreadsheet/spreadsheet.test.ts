import { describe, expect, it } from 'vitest'
import ExcelJS from 'exceljs'
import { evaluate } from './formula'
import { exportWorkbook, modelWorkbook, readModel } from './workbook'

const open = async (b: Buffer) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(b as never); return wb }
const none = () => null

describe('GAPS-1 — formulas', () => {
  it.each([['=2+3*4', 14], ['=(2+3)*4', 20], ['=-2*-3', 6], ['=ROUND(10/3,2)', 3.33], ['=IF(2>1,"yes","no")', 'yes'], ['=110%*50', 55.00000000000001], ['=MAX(1,9,4)-MIN(3,2)', 7]])('%s', (f, v) => {
    expect(evaluate(f as string, none)).toBe(v)
  })
  it.each(['=WEBSERVICE("http://x")', '=HYPERLINK("http://x")', "='[other.xlsx]S'!A1", '=1/0', '=A1:A3', '=SUM(1', "=cmd|'/c calc'!A1", '=1 2'])('refuses %s', f => {
    expect(() => evaluate(f, none)).toThrow()
  })
})

describe('GAPS-1 — a model with live formulas', () => {
  const model = { title: 'Cash flow', notes: ['Takings: your average week from the till. Rent: you told me.'], sheets: [
    { name: 'Inputs', columns: [{ header: 'Item' }, { header: 'Weekly', format: 'money' }], rows: [['Takings', 9000], ['Wages', 3200], ['Rent', 1100]] },
    { name: 'Weeks', columns: [{ header: 'Week' }, { header: 'In' }, { header: 'Out' }, { header: 'Balance', format: 'money' }], rows: [[1, '=Inputs!B2', '=Inputs!B3+Inputs!B4', '=B2-C2'], [2, '=Inputs!B2', '=Inputs!B3+Inputs!B4', '=D2+B3-C3'], ['Total', '=SUM(B2:B3)', '=SUM(C2:C3)', '=B4-C4']] },
  ] }
  it('keeps the formulas and saves the right answer beside each', async () => {
    const m = readModel(model); if ('error' in m) throw new Error(m.error)
    const { buffer, formulas } = await modelWorkbook(m)
    expect(formulas).toBe(9)
    const ws = (await open(buffer)).getWorksheet('Weeks')!
    expect(ws.getCell('D3').value).toEqual({ formula: 'D2+B3-C3', result: 9400 })
    expect(ws.getCell('D4').value).toEqual({ formula: 'B4-C4', result: 9400 })
    expect((await open(buffer)).getWorksheet('Notes')).toBeTruthy()
  })
  it('names the cell when a formula is wrong, circular or points nowhere', async () => {
    const bad = (f: string) => { const m = readModel({ ...model, sheets: [{ name: 'S', columns: ['a', 'b'], rows: [[1, f]] }] }); if ('error' in m) throw new Error(m.error); return modelWorkbook(m) }
    await expect(bad('=B2+1')).rejects.toThrow('Cell B2 on "S": it refers to itself')
    await expect(bad('=Gone!A2')).rejects.toThrow('no sheet called "Gone"')
  })
  it('will not build without notes or without a formula', () => {
    expect(readModel({ ...model, notes: [] })).toHaveProperty('error')
    expect(readModel({ ...model, sheets: [model.sheets[0]] })).toHaveProperty('error')
  })
})

describe('GAPS-1 — the Excel export', () => {
  it('totals what adds up, values stock by formula, and leaves an unknown cost blank', async () => {
    const ws = (await open(await exportWorkbook('Stock', [{ name: 'Latte', cost_price: 1.5, stock_quantity: 10 }, { name: 'Cake', cost_price: null, stock_quantity: 4 }]))).worksheets[0]
    expect(ws.getCell('C4').value).toEqual({ formula: 'SUM(C2:C3)', result: 14 })
    expect(ws.getCell('D2').value).toEqual({ formula: 'B2*C2', result: 15 })
    expect(ws.getCell('D3').value).toBeNull(); expect(ws.getCell('B3').value).toBeNull()
    expect(ws.getCell('B4').value).toBeNull() // costs per item are not added up
  })
  it('cents become dollars once, in the cell and the total', async () => {
    const ws = (await open(await exportWorkbook('Bills', [{ amount_cents: 1250 }, { amount_cents: 750 }]))).worksheets[0]
    expect(ws.getCell('A2').value).toBe(12.5); expect(ws.getCell('A4').value).toEqual({ formula: 'SUM(A2:A3)', result: 20 })
  })
})
