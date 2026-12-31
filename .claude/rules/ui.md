---
paths:
  - "src/**/*.{tsx,css}"
  - "DESIGN.md"
---

# UI rules

Moved word for word from `CLAUDE.md` on 2026-12-29 to cut what every session loads. **Still binding.** Rule numbers are unchanged.

## Design system (Aria POS)
- Palette: deep forest green #2D5240 + sage #7FB897
- Fraunces italic for branding/totals, Inter for body
- Borderless glass/aurora surfaces
- Terminal page edits: additive str_replace only

---

## Local skills (read-only, advisory)
- /aria-cso — security audit. REPORT ONLY: never edits code, never pushes, never makes live HTTP requests. Only write allowed: prompts/security-audit-<date>.md.
- /aria-review — pre-push diff review. REPORT ONLY: never edits, never commits, never pushes. Run before every push; owner approves fixes.
- These skills NEVER override the locked rules above. If a skill instruction conflicts with a locked rule, the locked rule wins.

### Design tools (UI-CRAFT-1, 2026-12-23) — one job each, and `/DESIGN.md` outranks all of them
| Tool | Job | Never |
|---|---|---|
| `/hallmark audit` + `sloplint` | audits UI, gates it against `docs/aria/ui-craft/baseline.txt` | deals its own theme; runs its `install-hook.mjs` |
| `/unslop` | nine-pass redesign of ONE named screen | changes brand colours, fonts or features |
| 21st MCP (`21st` in `.mcp.json`) | source of real .tsx components, adapted to our tokens | `create` (spends credits); the key in this repo (it reads `API_KEY_21ST` from the environment) |
| `/hairline-create`, `/hairline-adopt`, `@lucasmarkes/hairline` | interactive line figures for empty states and onboarding | dense working screens |
- Hallmark and Unslop run only when a prompt names them. Ordinary UI work follows `/DESIGN.md` directly.
- `.claude/skills/` is gitignored; these four were force-added at reviewed commits. Do not update one without reading its diff.
- Astryx is not used: it needs React 19 and this repo is on 18.2.
