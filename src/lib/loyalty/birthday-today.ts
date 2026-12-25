/** People whose birthday (a 'YYYY-MM-DD' date) falls on this month and day ('MM-DD'). In a year with no 29 February, those born then count on the 28th. */
export function bornOn<T extends Record<string, unknown>>(people: T[], mmdd: string, year = new Date().getFullYear()): T[] {
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
  const days = mmdd === '02-28' && !leap ? ['02-28', '02-29'] : [mmdd]
  return people.filter(p => typeof p.birthday === 'string' && days.includes(p.birthday.slice(5, 10)))
}
