# CANOPY-SHIFT-1 (M170, with the first part of M171) — 26 Dec 2026
**Built:** `/canopy` ("Today"): open the business, run it, close it. Engine in `src/lib/canopy/` (each part of the shop is one entry in `PARTS`; a shop gets the parts that fit it), route `/api/canopy/shift`, table draft `ddl-pack/30_canopy_shifts.sql`. Tills are opened and closed by the existing `/api/pos/sessions`, so cash is counted in one place.
**Desktop app:** Today opens first and after each owner unlock; links open their own pane; locking now covers open panes; process sandbox on; controls answer Canopy's own screen only; ten dock apps that showed made-up data open the real page.
**Still sample content in the desktop app:** the desktop icons, the weather and the Xero and App Store windows.
**Not built:** Aria's words inside the day, automatic drafts for tomorrow, staff view of the day, offline. No Windows installer was made or tested; the app was run on Linux.
**Flow:** `scripts/phone-pass/canopy-flow.mjs` (needs `DDL=drafts`).
