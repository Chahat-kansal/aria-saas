// BRAIN-8 — the same figure substitution as the HTML template, as plain text, for the Word,
// PowerPoint and Excel exporters. One substitution rule for every format (failure pattern #4).

import type { ArtifactCheckIssue, ArtifactLedger } from '../types'
import { cleanModelText } from '../guards'
import { formatFigure, UNKNOWN_TEXT } from '../design/format'
import { FIG_RE } from '../spec'

export function plainInline(text: string, ledger: ArtifactLedger, issues: ArtifactCheckIssue[]): string {
  return cleanModelText(text, issues).replace(FIG_RE, (_m, key: string) => {
    const f = ledger.figures[key]
    return f ? formatFigure(f) : UNKNOWN_TEXT
  })
}
