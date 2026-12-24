import ts from 'typescript'

/** M23 — is this file one that runs in the owner's browser? "use client" at the top, or anything under src/components. */
export function isClientFile(path: string, text: string): boolean {
  if (!/\.tsx?$/.test(path) || /\.test\.tsx?$/.test(path)) return false
  return path.startsWith('src/components/') || /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*['"]use client['"]/.test(text)
}

/**
 * How many times a file reaches for the browser's own fetch: fetch(…), window.fetch(…), or fetch handed on under
 * another name. Read from the syntax tree, so a comment, a string, apiFetch or client.fetchQuery is not counted.
 */
export function rawFetches(path: string, text: string): number {
  if (!/\bfetch\b/.test(text)) return 0
  const src = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  let n = 0
  const visit = (node: ts.Node) => {
    if (ts.isIdentifier(node) && node.text === 'fetch') {
      const p = node.parent
      const member = ts.isPropertyAccessExpression(p) && p.name === node
      // Typing it, comparing it, or putting something else in its place is not reaching for it (CommunityGate holds the page's saves until a guest has joined).
      const at = member ? p.parent : p, here = member ? p : node
      const idle = ts.isTypeQueryNode(at) || ts.isQualifiedName(p) || (ts.isBinaryExpression(at) && (/^[!=]==?$/.test(at.operatorToken.getText()) || (at.operatorToken.kind === ts.SyntaxKind.EqualsToken && at.left === here)))
      if (idle) { ts.forEachChild(node, visit); return }
      if (member ? /^(window|self|globalThis)$/.test(p.expression.getText()) : !(ts.isTypeQueryNode(p) || ts.isPropertyAssignment(p) && p.name === node || ts.isPropertySignature(p) || ts.isParameter(p) || ts.isMethodDeclaration(p) || ts.isJsxAttribute(p))) n++
    }
    ts.forEachChild(node, visit)
  }
  visit(src)
  return n
}
