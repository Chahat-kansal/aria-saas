/** A first draw must match the server's. framer-motion's useReducedMotion answers at once on the phone, so the two differ when "reduce motion" is on. */
import { execSync } from 'node:child_process'
import { expect, it } from 'vitest'
it('reduce motion is read with @/lib/motion, never with framer-motion', () => {
  const found = execSync(`grep -rlE "import \\{[^}]*useReducedMotion[^}]*\\} from '(framer-motion|motion/react)'" src --include=*.ts --include=*.tsx || true`).toString().trim().split('\n').filter(f => f && !f.endsWith('motion-safe.test.ts'))
  expect(found).toEqual([])
})
