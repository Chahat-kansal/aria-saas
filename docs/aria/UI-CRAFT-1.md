# MEGA-SPRINT · UI-CRAFT-1 — four design tools wired in, then used on the owner dashboard

RULES 0, 2, 3, 3a, 5, 14, 15, 17, 20, 21 apply. One commit per phase, ONE push at the end. Run log: `docs/aria/RUN-UI-CRAFT-1.md`.
No schema, no route handlers, no money logic. UI and tooling only. Phases 3 and 5 may run as parallel agents (no shared files); 2 and 4 run alone.

## FACTS (measured 23 Dec 2026 on origin/main; re-measure before acting)
- React **18.2.0**, Next ^14.2.35, Tailwind ^3.4.9, framer-motion AND motion both installed.
- Hallmark `sloplint --scope app` on `src/app/dashboard`: **3,387 FAIL · 251 REFLEX · 75 WARN, 267 files.**

| Gate | Meaning | Hits | Files |
|---|---|---|---|
| 48 | inline colour literal | 2,684 | 142 |
| 30a | emoji as icon | 243 | 66 |
| 26a | no `:focus-visible` in file | 140 | 140 |
| 63 | middle-dot meta string | 117 | 53 |
| 19 | dash in copy | 83 | 81 |
| 67 | tiny tracked capitals | 53 | 22 |
| 27 | motion with no reduced-motion variant | 27 | 27 |
| 33 | svg with no aria | 23 | 15 |
| 10a | `transition-all` | 11 | 9 |

- 540 distinct six-digit hex values across `src/app/dashboard` + `src/components` (.tsx).
- Worst pages: agents 200, social 138, recipes 128, warehouse/suppliers 118, integrations 103, seo 98.
- The linter is static and file-by-file. 26a and 27 can be false when `globals.css` already covers them. Check there FIRST.

## WHO DOES WHAT (one job each; never two tools on one decision)
| Tool | Job | Not allowed to |
|---|---|---|
| DESIGN.md (Phase 1) | the law; outranks all four | — |
| Hallmark | audit + lint gate | deal its own theme, auto-fire on edits |
| Unslop | nine-pass redesign of ONE named screen | change brand colours, fonts, features |
| 21st | source of real .tsx components | bring its own colours, fonts or a second icon set |
| Hairline | interactive line figures: empty states, onboarding | appear on dense working screens |

Astryx was dropped by the founder on 23 Dec 2026 (needs React 19; `.npmrc` has `legacy-peer-deps=true`, so npm would NOT have warned).

---
## PHASE 1 — WIRE + LAW — ✅ DONE 23 Dec 2026
See `docs/aria/RUN-UI-CRAFT-1.md`. Do not reinstall. If `API_KEY_21ST` is unset, Phase 4 builds by hand.

## PHASE 2 — COLOUR TO TOKENS (six worst pages only)
SCOPE agents, social, recipes, warehouse/suppliers, integrations, seo.
⚠ **THE LIGHT THEME WILL BITE.** Under `html[data-theme="light"]`, `--violet` and `--text-violet` become Square blue `#006AFF`. Swapping `#7FB897` for `var(--violet)` turns sage BLUE in light mode. Add fixed tokens (`--brand-sage`, `--brand-forest`, `--brand-bronze`, `--brand-amber`, `--brand-red`), same in both themes, for brand hits. Use the themed tokens only for text, surface and border roles.
⚠ Token values must equal the literal they replace. Near-duplicates (`#1d9e75`, `#22c55e`, `#ef4444`, `#f59e0b`) are NOT merged here: list them with counts for a founder decision.
⚠ `#hex` passed to canvas, Recharts or an email template cannot take `var()`. Leave and list.
VERIFY dark-mode screenshots before/after: pixel diff ~0. Light mode: screenshot, list every visible change. Gate 48 count per page before/after.

## PHASE 3 — ACCESS + ICONS (all dashboard files)
SCOPE focus ring once in `globals.css` if absent; one global reduced-motion block; aria on 23 svgs; name the property on 11 `transition-all`; emoji-as-icon to lucide in 66 files.
⚠ Emoji inside user content, AI output, message templates or DB values is DATA. Do not touch it.
⚠ Do not chase gate 19: "—" as an empty-value mark is legitimate.
⚠ The reduced-motion block must not reach the protected assets if it alters them for normal users.
VERIFY tab through three pages with screenshots of the ring; lint delta per gate; vitest green (snapshots may hold emoji).

## PHASE 4 — ONE SCREEN, DONE PROPERLY: `/dashboard`
SCOPE `src/app/dashboard/page.tsx` and its children. Run `/unslop`, all nine passes, directed by DESIGN.md.
- Pre-answered, do not stop for it: Character = calm, exact, alive. World = the shopfront through a trading day. Moment = a scene header whose light follows the store's local time and whose elements are each bound to a real figure. Signature = the day line: sales pulse, deliveries, shifts on one strip.
- Skip Unslop's image generation (costs money). Build the scene in SVG/CSS + the installed motion library.
- Components: 21st `find` → `show`, then adapt. Free tier is **2 code retrievals a day**: search widely, retrieve at most 2, log both with source URL and licence. `create` spends credits: never call it.
- Interactions here: Tab Pill Glide, Origin-Aware Menu, Skeleton Handoff, Hold to Confirm (approvals only).
⚠ RULE 0. List every card, link and action on the page BEFORE editing; the same list must exist after.
⚠ Test with a store that has sales AND one with none. A scene with no data must look intentional.
PARK if the inventory list cannot be matched.
VERIFY 1440 / 768 / 390px, dark + light, both stores; before/after list; `sloplint --url` with zero new FAIL vs baseline; FPS trace of the header.

## PHASE 5 — HAIRLINE
SCOPE three real empty states, stock figures, stroke from tokens: `Basket` = no orders, `Drawer` = no files, `Plot` = no sales yet. Plus ONE custom figure via `/hairline-create`: a shopfront whose awning lifts as the pointer nears.
⚠ Dynamic import; must not enter the shared bundle. `prefers-reduced-motion` = still pose. Touch must work.
VERIFY rendered at 390px on touch; bundle delta reported.

## PHASE 6 — GATE + REPORT
tsc 0 · BUILD_EXIT=0 from the log (never the wrapper) · vitest · `npm run check:live` · re-run lint against baseline · one push · CI and deploy confirmed.
Run log ends with: lint table before/after · screenshots · retrieved components + licences · parked items · near-duplicate colours for decision · next three screens by lint score.

URGENT (stop the run, report): a secret in any diff · a protected file changed · an install script that runs network or shell code not in the reviewed tree.
