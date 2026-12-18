// Moved verbatim from src/app/api/staff/award-rates/route.ts (MB1 P3) so the roster's
// underpays-nobody check reads the SAME table the award-rates route serves — one copy, not two.
// Values are unchanged. ⚠ They already disagree with roster.ts/payroll.ts on Sunday (1.50 / 1.75
// here vs 2.00 there) — recorded in docs/aria/RUN-MB1.md, deliberately not reconciled (money).
// Nothing here is a statement of award compliance (decision #3, M165 open).

// AU Fair Work penalty multipliers (General Retail Industry Award + Hospitality Award)
export const AU_AWARD_RATES = {
  retail: {
    name: 'General Retail Industry Award 2020',
    levels: [
      { level: 'Level 1', base_hourly: 23.23 },
      { level: 'Level 2', base_hourly: 24.45 },
      { level: 'Level 3', base_hourly: 25.80 },
      { level: 'Level 4', base_hourly: 27.32 },
    ],
    multipliers: { weekday: 1.0, saturday: 1.25, sunday: 1.50, public_holiday: 2.25, overtime_1: 1.50, overtime_2: 2.0 },
  },
  hospitality: {
    name: 'Hospitality Industry (General) Award 2020',
    levels: [
      { level: 'Food & Bev Grade 1', base_hourly: 23.23 },
      { level: 'Food & Bev Grade 2', base_hourly: 24.45 },
      { level: 'Cook Grade 1', base_hourly: 25.80 },
      { level: 'Cook Grade 2', base_hourly: 27.32 },
    ],
    multipliers: { weekday: 1.0, saturday: 1.25, sunday: 1.75, public_holiday: 2.25, overtime_1: 1.50, overtime_2: 2.0 },
  },
}

// AU public holidays 2025-2026 (national + VIC)
export const PUBLIC_HOLIDAYS = [
  '2025-12-25','2025-12-26','2026-01-01','2026-01-26','2026-03-09',
  '2026-04-03','2026-04-04','2026-04-05','2026-04-06','2026-04-25',
  '2026-06-01','2026-11-03','2026-12-25','2026-12-26',
]
