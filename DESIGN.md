# Aria design law (outranks any design skill)
Product: an AI co-owner for cafés, restaurants and retail. Character: calm, exact, alive.
World: a real counter seen at night. Near-black ground, the food or stock itself as the colour, one lime.
(Direction the founder picked 23 Dec 2026, on trial at `/pos/terminal-next` only. Every other screen keeps the locked
colours below until he approves a change to it.)

## Locked
- Dashboard: sage #7FB897, forest #2D5240, bronze #C9A37A, amber #BA7517, red #E24B4A.
- Dashboard type: Cormorant display, Outfit everything else. POS: per CLAUDE.md.
- Community and customer surfaces are Pipel (#fafafa / #0a0a0a / #d9f54e). Never mix the two.
- Never edit: AnimatedBg, FlyToCart, CursorGlow, pos-sfx.ts, aria-voice-guide.ts.

## Rules
- One bright moment per screen: lit, moving, bound to a REAL figure, opens that figure on tap. Everything else quiet.
- Glow, aurora and glass are allowed in that moment and in the protected assets. Nowhere else.
- Every number comes from the database. No number, no element. Never placeholder data.
- Colour comes from tokens. No hex in a component.
- Icons: lucide, one stroke, 16 or 18px. No emoji as icons.
- Motion: 150-250ms for controls, up to 500ms for scenes, transform and opacity only, reduced-motion always honoured.
- Every control: default, hover, focus-visible, active, disabled, loading, error, success.
- Empty states say what will appear and offer the one action that starts it.
- Not basic: if the screen could belong to another product after a logo swap, it is not finished.
