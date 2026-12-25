import { describe, expect, it } from 'vitest'
import { csvCell, guessColumns, likelyTwins, toCustomerRows } from './csv-columns'

describe('bringing a customer list in', () => {
  it('knows the usual column names and leaves out what it does not', () => {
    expect(guessColumns(['First Name', 'Surname', 'Mobile Number', 'E-mail Address', 'Marketing consent', 'LTV'])).toEqual({ 'First Name': 'first_name', Surname: 'last_name', 'Mobile Number': 'phone', 'E-mail Address': 'email', 'Marketing consent': 'ignore', LTV: 'ignore' })
    expect(guessColumns(['Phone', 'Mobile'])).toEqual({ Phone: 'phone', Mobile: 'ignore' })
  })
  it('joins the names and drops a row with nobody in it', () => {
    expect(toCustomerRows([{ a: 'Aashi', b: 'Gupta', c: '0400' }, { a: '', b: '', c: '' }], { a: 'first_name', b: 'last_name', c: 'phone' })).toEqual([{ phone: '0400', name: 'Aashi Gupta' }])
  })
  it('writes cells a spreadsheet will not run', () => {
    expect([csvCell('=HYPERLINK("x")'), csvCell('+61 400 000 100'), csvCell('-5+2'), csvCell('Say "hi"'), csvCell(null)]).toEqual(['"\'=HYPERLINK(""x"")"', '"+61 400 000 100"', '"\'-5+2"', '"Say ""hi"""', '""'])
  })
  it('finds the same person entered twice, once', () => {
    const p = (id: string, name: string, phone: string | null, email: string | null) => ({ id, name, phone, email })
    expect(likelyTwins([p('1', 'Ben Lee', '+61400000102', 'b@x.au'), p('2', 'B Lee', '0400 000 102', 'B@x.au'), p('3', 'Chloe', null, null), p('4', 'chloe ', null, null), p('5', 'Emily', null, null)]).map(t => t.map(x => x.id))).toEqual([['1', '2'], ['3', '4']])
  })
})
