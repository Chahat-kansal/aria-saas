/**
 * M22 POS-STORE — test kit: parse the terminal page's state declarations.
 *
 * Finds every `const [x, setX] = useState<T>(init)` (pre-M22 form) and every
 * `const [x, setX] = posStore.slice<T>('x', init)` (migrated form), with balanced-bracket scanning
 * so multi-line type arguments (customerScan, expiryPrompt) parse whole. Whitespace is normalised
 * to single spaces so column alignment in the page is not part of the comparison.
 *
 * Used by terminal-store.test.ts to prove every migrated declaration is the baseline declaration
 * with only the storage changed: same names, same type argument, same initial expression.
 */
export interface StateDecl {
  name: string;
  setter: string;
  typeArg: string | null;
  init: string;
  form: 'useState' | 'slice';
  /** For the slice form: the key string passed as the first argument. */
  key: string | null;
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

function scanBalanced(src: string, start: number, open: string, close: string): number {
  // returns index just past the matching close bracket; src[start] must be `open`
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    const ch = src[i];
    // skip string literals
    if (ch === "'" || ch === '"' || ch === '`') {
      const q = ch; i++;
      while (i < src.length && src[i] !== q) { if (src[i] === '\\') i++; i++; }
      continue;
    }
    // `=>` inside a type argument is not a closing angle bracket
    if (open === '<' && ch === '>' && src[i - 1] === '=') continue;
    if (ch === open) depth++;
    else if (ch === close) { depth--; if (depth === 0) return i + 1; }
  }
  throw new Error('unbalanced ' + open + close + ' at ' + start);
}

function splitFirstArg(args: string): [string, string] {
  // split "'key', init" at the first top-level comma
  let depth = 0;
  for (let i = 0; i < args.length; i++) {
    const ch = args[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      const q = ch; i++;
      while (i < args.length && args[i] !== q) { if (args[i] === '\\') i++; i++; }
      continue;
    }
    if ('([{<'.includes(ch)) depth++;
    else if (')]}>'.includes(ch)) depth--;
    else if (ch === ',' && depth === 0) return [args.slice(0, i), args.slice(i + 1)];
  }
  return [args, ''];
}

export function parseStateDecls(src: string): StateDecl[] {
  const out: StateDecl[] = [];
  const re = /const \[\s*(\w+)\s*,\s*(\w+)\s*\]\s*=\s*(useState|posStore\.slice)\s*/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    let i = m.index + m[0].length;
    let typeArg: string | null = null;
    if (src[i] === '<') {
      const end = scanBalanced(src, i, '<', '>');
      typeArg = norm(src.slice(i + 1, end - 1));
      i = end;
    }
    while (/\s/.test(src[i])) i++;
    if (src[i] !== '(') throw new Error('expected ( after ' + m[0]);
    const end = scanBalanced(src, i, '(', ')');
    const args = src.slice(i + 1, end - 1);
    const form = m[3] === 'useState' ? 'useState' : 'slice';
    let key: string | null = null;
    let init = args;
    if (form === 'slice') {
      const [k, rest] = splitFirstArg(args);
      key = norm(k).replace(/^'|'$/g, '');
      init = rest;
    }
    out.push({ name: m[1], setter: m[2], typeArg, init: norm(init), form, key });
  }
  return out;
}
