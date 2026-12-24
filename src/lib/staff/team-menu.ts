/** TEAM-4 — every place in the team area, once. TeamNav draws it; team-menu.test.ts holds it to the pages that exist. */
export const MAIN: Array<[string, string]> = [['', 'Today'], ['/roster', 'Roster'], ['/timesheets', 'Timesheets'], ['/leave', 'Leave'], ['/people', 'People'], ['/payroll', 'Pay']]
export const MORE: Array<[string, Array<[string, string, string]>]> = [
  ['Talk to the team', [['/messages', 'Messages', 'Chats with your staff'], ['/announcements', 'Announcements', 'One note to everyone'], ['/handbook', 'Handbook', 'Your rules and how-tos'], ['/training', 'Training', 'Courses and certificates']]],
  ['Bring people in', [['/hiring', 'Hiring', 'Job ads and applications'], ['/onboarding', 'New starters', 'Paperwork before day one'], ['/import', 'Import staff', 'From a file or another app']]],
  ['Run the roster', [['/away', 'Someone is away', 'Find cover for a shift'], ['/rules', 'Roster rules', 'Hours, breaks and wage target'], ['/sites', 'Sites', 'Who works where']]],
  ['Check and control', [['/reports', 'Reports', 'Hours, wages, lateness'], ['/performance', 'Performance', 'Sales and hours per person'], ['/permissions', 'Manager permissions', 'What managers may do'], ['/pos-users', 'Till logins', 'Who can use the till'], ['/inventory-team', 'Stock app logins', 'Who can count stock']]],
]
