/** What the team menu holds. Kept apart from the menu itself so a plain test can read it (team-nav.test.ts could not load the screen file, so it had never run). */
export const MAIN: Array<[string, string]> = [['', 'Today'], ['/roster', 'Roster'], ['/timesheets', 'Timesheets'], ['/leave', 'Leave'], ['/people', 'People'], ['/payroll', 'Pay']]
export const MORE: Array<[string, Array<[string, string, string]>]> = [
  ['Talk to the team', [['/messages', 'Messages', 'One person, everyone, or a notice'], ['/handbook', 'Handbook', 'Your rules and how-tos'], ['/training', 'Training', 'Courses and certificates']]],
  ['Bring people in', [['/hiring', 'Hiring', 'Job ads and applications'], ['/onboarding', 'New starters', 'Paperwork before day one'], ['/import', 'Import staff', 'From a file or another app']]],
  ['Run the roster', [['/away', 'Someone is away', 'Find cover for a shift'], ['/rules', 'Roster rules', 'Hours, breaks and wage target'], ['/sites', 'Sites', 'Who works where']]],
  ['Check and control', [['/reports', 'Reports', 'Hours, wages, lateness'], ['/performance', 'Performance', 'Sales and hours per person'], ['/permissions', 'Manager permissions', 'What managers may do']]],
]
