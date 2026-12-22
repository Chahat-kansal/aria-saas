// PARITY-8 P5 — the mini-app formula language. ONE implementation, written as plain ES5 source so the
// very same code runs (a) inside the sandboxed mini-app page and (b) on the server, where every
// formula the model writes is parsed and checked before the app is saved. No eval of model text:
// formulas are tokenised and parsed by this recursive-descent parser; only the operators and the
// functions listed below exist.
//
//   numbers 12 3.5 · field keys tips_total · group fields staff.hours (inside sum/avg/min/max/count)
//   + - * / % ( ) · < <= > >= == != · && || ! · if(cond, a, b)
//   pow(base, exponent) (loan repayments, growth)
//   round(x[, dp]) floor ceil abs min(a, b, …) max(…) · sum(g.f) avg(g.f) count(g) · price(product_field)
//
// A formula that refers to an unknown key, an unknown function, or does not parse is rejected.

export const EXPR_SRC = `
function ariaExpr(src) {
  var s = String(src == null ? '' : src); if (s.length > 400) throw new Error('formula too long');
  var toks = [], i = 0, m;
  var re = /\\s*(?:(\\d+(?:\\.\\d+)?)|([a-z_][a-z0-9_]*(?:\\.[a-z_][a-z0-9_]*)?)|(<=|>=|==|!=|&&|\\|\\||[-+*\\/%()<>!,]))/y;
  while (i < s.length) {
    if (/^\\s*$/.test(s.slice(i))) break;
    re.lastIndex = i; m = re.exec(s);
    if (!m) throw new Error('cannot read "' + s.slice(i, i + 12) + '"');
    toks.push(m[1] != null ? { t: 'n', v: parseFloat(m[1]) } : m[2] != null ? { t: 'id', v: m[2] } : { t: 'op', v: m[3] });
    i = re.lastIndex;
  }
  var p = 0, refs = {}, groups = {}, fnsUsed = {};
  var FN = { round: 1, floor: 1, ceil: 1, abs: 1, min: 1, max: 1, sum: 1, avg: 1, count: 1, price: 1, pow: 1, 'if': 1 };
  function peek() { return toks[p]; }
  function eat(v) { var t = toks[p]; if (!t || t.v !== v) throw new Error('expected ' + v); p++; }
  function primary() {
    var t = toks[p++];
    if (!t) throw new Error('formula ends too early');
    if (t.t === 'n') return { k: 'n', v: t.v };
    if (t.t === 'op' && t.v === '(') { var e = or(); eat(')'); return e; }
    if (t.t === 'op' && (t.v === '-' || t.v === '!')) return { k: 'u', op: t.v, a: unary() };
    if (t.t === 'id') {
      var nx = peek();
      if (nx && nx.v === '(') {
        if (!FN[t.v]) throw new Error('unknown function ' + t.v);
        fnsUsed[t.v] = 1; p++;
        var args = [];
        if (peek() && peek().v !== ')') { args.push(or()); while (peek() && peek().v === ',') { p++; args.push(or()); } }
        eat(')');
        if ((t.v === 'sum' || t.v === 'avg' || t.v === 'count') && !(args[0] && (args[0].k === 'g' || (t.v === 'count' && args[0].k === 'r')))) throw new Error(t.v + '() needs a group field like staff.hours');
        if (t.v === 'count' && args[0].k === 'r') { groups[args[0].v] = 1; delete refs[args[0].v]; args[0] = { k: 'g', g: args[0].v, f: null }; }
        if (t.v === 'price' && !(args[0] && args[0].k === 'r')) throw new Error('price() needs a product field');
        if (t.v === 'if' && args.length !== 3) throw new Error('if() needs three parts');
        if (t.v === 'pow' && args.length !== 2) throw new Error('pow() needs two parts');
        return { k: 'f', f: t.v, a: args };
      }
      if (t.v.indexOf('.') > 0) { var gp = t.v.split('.'); groups[gp[0]] = 1; return { k: 'g', g: gp[0], f: gp[1] }; }
      refs[t.v] = 1; return { k: 'r', v: t.v };
    }
    throw new Error('unexpected "' + t.v + '"');
  }
  function unary() { return primary(); }
  function bin(next, ops) { return function () { var a = next(); while (peek() && ops.indexOf(peek().v) >= 0) { var op = toks[p++].v; a = { k: 'b', op: op, a: a, b: next() }; } return a; }; }
  var mul = bin(unary, ['*', '/', '%']), add = bin(mul, ['+', '-']), cmp = bin(add, ['<', '<=', '>', '>=', '==', '!=']), and = bin(cmp, ['&&']), or = bin(and, ['||']);
  var ast = or();
  if (p < toks.length) throw new Error('unexpected "' + toks[p].v + '"');
  function own(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function num(x) { return typeof x === 'number' && isFinite(x) ? x : null; }
  function ev(n, env) {
    switch (n.k) {
      case 'n': return n.v;
      case 'r': return own(env.values, n.v) ? env.values[n.v] : null;
      case 'g': return null;
      case 'u': { var a = ev(n.a, env); if (n.op === '!') return !a; a = num(a); return a === null ? null : -a; }
      case 'b': {
        var x = ev(n.a, env), y = ev(n.b, env);
        if (n.op === '&&') return !!x && !!y; if (n.op === '||') return !!x || !!y;
        if (n.op === '==') return x === y; if (n.op === '!=') return x !== y;
        x = num(x); y = num(y); if (x === null || y === null) return null;
        switch (n.op) { case '+': return x + y; case '-': return x - y; case '*': return x * y;
          case '/': return y === 0 ? null : x / y; case '%': return y === 0 ? null : x % y;
          case '<': return x < y; case '<=': return x <= y; case '>': return x > y; case '>=': return x >= y; }
        return null;
      }
      case 'f': {
        if (n.f === 'if') return ev(n.a[0], env) ? ev(n.a[1], env) : ev(n.a[2], env);
        if (n.f === 'sum' || n.f === 'avg' || n.f === 'count') {
          var rows = own(env.groups, n.a[0].g) ? env.groups[n.a[0].g] : [], tot = 0, c = 0;
          for (var r = 0; r < rows.length; r++) { if (n.f === 'count') { c++; continue; } var v = num(own(rows[r], n.a[0].f) ? rows[r][n.a[0].f] : null); if (v !== null) { tot += v; c++; } }
          if (n.f === 'count') return c; if (n.f === 'sum') return tot; return c ? tot / c : null;
        }
        if (n.f === 'price') { var pv = own(env.values, n.a[0].v) ? env.values[n.a[0].v] : null; var pr = pv != null && own(env.prices, String(pv)) ? env.prices[String(pv)] : undefined; return num(pr === undefined ? null : pr); }
        var vals = []; for (var k = 0; k < n.a.length; k++) { var vv = num(ev(n.a[k], env)); if (vv === null) return null; vals.push(vv); }
        switch (n.f) {
          case 'round': { var d = vals.length > 1 ? Math.max(0, Math.min(6, Math.floor(vals[1]))) : 0; var f = Math.pow(10, d); return Math.round(vals[0] * f) / f; }
          case 'floor': return Math.floor(vals[0]); case 'ceil': return Math.ceil(vals[0]); case 'abs': return Math.abs(vals[0]);
          case 'pow': return num(Math.pow(vals[0], vals[1]));
          case 'min': return vals.length ? Math.min.apply(null, vals) : null; case 'max': return vals.length ? Math.max.apply(null, vals) : null;
        }
        return null;
      }
    }
    return null;
  }
  return { refs: Object.keys(refs), groups: Object.keys(groups), fns: Object.keys(fnsUsed), ast: ast, evaluate: function (env) { return ev(ast, env); } };
}
`

/** Row-level formulas inside a group see the row's own fields AND the top-level fields. */
export interface ExprEnv { values: Record<string, unknown>; groups: Record<string, Array<Record<string, unknown>>>; prices?: Record<string, number | null> }
/** The parsed formula. Read by the spreadsheet export and the hidden-number check; never executed as code. */
export type ExprNode =
  | { k: 'n'; v: number } | { k: 'r'; v: string } | { k: 'g'; g: string; f: string | null }
  | { k: 'u'; op: string; a: ExprNode } | { k: 'b'; op: string; a: ExprNode; b: ExprNode } | { k: 'f'; f: string; a: ExprNode[] }
export interface CompiledExpr { refs: string[]; groups: string[]; fns: string[]; ast: ExprNode; evaluate: (env: ExprEnv) => unknown }

let compiled: ((src: string) => CompiledExpr) | null = null

/** The SAME source the mini-app page runs, compiled once on the server. Our own constant code, never model text. */
export function ariaExpr(src: string): CompiledExpr {
  if (!compiled) compiled = new Function(EXPR_SRC + '\nreturn ariaExpr;')() as (s: string) => CompiledExpr // eslint-disable-line @typescript-eslint/no-implied-eval
  return compiled(src)
}
