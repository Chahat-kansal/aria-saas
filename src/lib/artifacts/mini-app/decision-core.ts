// SIM-1 — the decision engine: evaluate, verdict, "what would change the answer", break-even, sweeps.
//
// Written as plain ES5 source, like expr.ts, so the SAME code runs in the sandboxed page (every slider
// move, with no AI call and no network) and on the server, where the self-check runs every formula at
// the presets and the extremes before the owner sees the tool. Uses ariaExpr — the one formula parser.
//
// BLANK IS NOT ZERO. A verdict that depends on an input nobody has filled in is state 'need' and names
// the input. Only a field marked `optional` counts as nothing while blank, and the page says so.

import { EXPR_SRC, type CompiledExpr } from './expr'
import type { ToolAppSpec } from './spec'

/** Number formats, shared by the page (every mini-app) and the server. */
export const FORMAT_SRC = `
function ariaSep(s) { var p = String(s).split('.'); p[0] = p[0].replace(/\\B(?=(\\d{3})+(?!\\d))/g, ','); return p.join('.'); }
function money(n) { var a = Math.abs(n).toFixed(2); return (n < 0 && Number(a) !== 0 ? '-' : '') + 'A$' + ariaSep(a); }
function fmt(v, unit, dp) {
  if (v === null || v === undefined || v === '' || (typeof v === 'number' && !isFinite(v))) return 'unknown';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v !== 'number') return String(v);
  var d = dp == null ? (unit === 'AUD' ? 2 : unit === 'percent' || unit === 'temperature' || unit === 'hours' ? 1 : 2) : dp;
  if (unit === 'AUD') return money(v);
  var r = Math.round(v * Math.pow(10, d)) / Math.pow(10, d); if (r === 0) r = 0;
  var t = Math.abs(r) >= 10000 ? ariaSep(r) : String(r);
  if (unit === 'percent') return t + '%'; if (unit === 'temperature') return t + ' °C'; if (unit === 'hours') return t + ' h';
  return t;
}
`

export const DECISION_CORE_SRC = `
function ariaDecision(APP) {
  var D = APP.decision, cache = {}, depCache = {}, F = {}, O = {};
  APP.fields.forEach(function (f) { F[f.key] = f; }); APP.outputs.forEach(function (o) { O[o.key] = o; });
  function comp(src) { return cache[src] || (cache[src] = ariaExpr(src)); }
  function blank(v) { return v === null || v === undefined || v === '' || (typeof v === 'number' && !isFinite(v)); }
  function deps(src) {
    if (depCache[src]) return depCache[src];
    var seen = {}, out = {};
    (function walk(s) { comp(s).refs.forEach(function (r) { if (seen[r]) return; seen[r] = 1; if (O[r]) walk(O[r].formula); else if (F[r]) out[r] = 1; }); })(src);
    return (depCache[src] = Object.keys(out));
  }
  /** An output resting on a blank input is unknown, even where if() would have found a branch without it. */
  function run(input) {
    var v = {};
    APP.fields.forEach(function (f) { var x = input[f.key]; if (blank(x)) x = f.type === 'checkbox' ? false : f.optional ? 0 : null; v[f.key] = x; });
    var env = { values: v, groups: {}, prices: {} };
    APP.outputs.forEach(function (o) { var r = null; if (!blanks(o.formula, v).length) try { r = comp(o.formula).evaluate(env); } catch (e) { r = null; } if (typeof r === 'number' && !isFinite(r)) r = null; v[o.key] = r === undefined ? null : r; });
    return v;
  }
  function blanks(src, v) { return deps(src).filter(function (k) { return v[k] === null; }); }
  function textRefs(t) { var out = []; String(t).replace(/\\{\\{(abs:)?([a-z][a-z0-9_]*)\\}\\}/g, function (m, a, k) { out.push(k); return m; }); return out; }
  /** state: 'need' (named inputs are blank) | 'unknown' (cannot be worked out, e.g. divided by nothing) | 'ok'. */
  function verdict(v) {
    var env = { values: v, groups: {}, prices: {} };
    for (var i = 0; i < D.verdict.length; i++) {
      var r = D.verdict[i], miss = blanks(r.when, v);
      if (miss.length) return { state: 'need', missing: miss, index: -1 };
      var bad = comp(r.when).refs.filter(function (k) { return v[k] === null; });
      if (bad.length) return { state: 'unknown', missing: bad, index: -1 };
      if (comp(r.when).evaluate(env)) {
        var refs = textRefs(r.text), m2 = [];
        refs.forEach(function (k) { blanks(k, v).forEach(function (b) { if (m2.indexOf(b) < 0) m2.push(b); }); });
        if (m2.length) return { state: 'need', missing: m2, index: i };
        var u = refs.filter(function (k) { return v[k] === null; });
        if (u.length) return { state: 'unknown', missing: u, index: i };
        return { state: 'ok', missing: [], index: i };
      }
    }
    return { state: 'unknown', missing: [], index: -1 };
  }
  function unitOf(k) { var x = O[k]; if (x) return { unit: x.unit, dp: x.dp }; x = F[k] || {}; return { unit: x.type === 'money' ? 'AUD' : x.type === 'percent' ? 'percent' : 'number', dp: undefined }; }
  function show(k, val) { var u = unitOf(k); return fmt(val, u.unit, u.dp); }
  function fill(text, v) { return String(text).replace(/\\{\\{(abs:)?([a-z][a-z0-9_]*)\\}\\}/g, function (m, a, k) { var x = v[k]; return show(k, a && typeof x === 'number' ? Math.abs(x) : x); }); }
  function copy(o) { var c = {}; for (var k in o) c[k] = o[k]; return c; }
  function range(f) { return [f.min == null ? 0 : f.min, f.max == null ? 100 : f.max]; }
  function snap(f, x, dir) {
    var lo = range(f)[0], hi = range(f)[1], wide = hi - lo;
    // Finer than the slider, so "or more" names the real turning point and not the next notch.
    var s = f.type === 'money' ? (wide <= 200 ? 0.05 : wide <= 5000 ? 1 : 10) : f.type === 'percent' ? 0.1 : f.step || 1;
    var n = (x - lo) / s, k = dir > 0 ? Math.ceil(n - 1e-9) : Math.floor(n + 1e-9);
    return Math.min(hi, Math.max(lo, Math.round((lo + k * s) * 1e6) / 1e6));
  }
  /** For each input the answer depends on: the nearest value at which the ANSWER changes. */
  function flips(input) {
    var v0 = run(input), base = verdict(v0), used = {}, out = [];
    if (base.state !== 'ok') return out;
    D.verdict.forEach(function (r) { deps(r.when).forEach(function (k) { used[k] = 1; }); });
    function at(k, x) { var c = copy(input); c[k] = x; var r = verdict(run(c)); return r.state === 'ok' ? r.index : -1; }
    function differs(i) { return i >= 0 && D.verdict[i].answer !== D.verdict[base.index].answer; }
    APP.fields.forEach(function (f) {
      if (!used[f.key]) return;
      if (f.type === 'checkbox') { var j = at(f.key, !v0[f.key]); if (differs(j)) out.push({ key: f.key, dir: 0, at: !v0[f.key], to: j, far: 0.5 }); return; }
      var cur = v0[f.key]; if (cur === null) return;
      var r = range(f), N = 80, best = null;
      [1, -1].forEach(function (dir) {
        var end = dir > 0 ? r[1] : r[0], span = Math.abs(end - cur); if (span <= 0) return;
        var prev = cur;
        for (var i = 1; i <= N; i++) {
          var x = cur + dir * span * i / N;
          if (differs(at(f.key, x))) {
            var a = prev, b = x;
            for (var n = 0; n < 24; n++) { var mid = (a + b) / 2; if (differs(at(f.key, mid))) b = mid; else a = mid; }
            var s = snap(f, b, dir), to = at(f.key, s);
            if (!differs(to)) { s = snap(f, s + dir * (f.step || 0.01) * 0.5, dir); to = at(f.key, s); }
            if (differs(to)) { var far = Math.abs(s - cur) / ((r[1] - r[0]) || 1); if (!best || far < best.far) best = { key: f.key, dir: dir, at: s, to: to, far: far }; }
            break;
          }
          prev = x;
        }
      });
      if (best) out.push(best);
    });
    return out.sort(function (a, b) { return a.far - b.far; });
  }
  /** The value of \`field\` (inside its range) at which \`output\` crosses \`target\`; null = it never does. */
  function solve(input, b) {
    var f = F[b.field], r = range(f), N = 120;
    function g(x) { var c = copy(input); c[b.field] = x; var v = run(c), t = comp(b.target).evaluate({ values: v, groups: {}, prices: {} }); return typeof v[b.output] === 'number' && typeof t === 'number' ? v[b.output] - t : null; }
    var px = r[0], pg = g(px); if (pg === 0) return px;
    for (var i = 1; i <= N; i++) {
      var x = r[0] + (r[1] - r[0]) * i / N, y = g(x);
      if (y === 0) return x;
      if (pg !== null && y !== null && (pg < 0) !== (y < 0)) { var a = px, c = x; for (var n = 0; n < 40; n++) { var m = (a + c) / 2, gm = g(m); if (gm === null) return null; if ((gm < 0) === (pg < 0)) a = m; else c = m; } return (a + c) / 2; }
      px = x; pg = y;
    }
    return null;
  }
  function sweep(input, key, outs, n) {
    var r = range(F[key]), pts = [];
    for (var i = 0; i <= n; i++) { var c = copy(input), x = r[0] + (r[1] - r[0]) * i / n; c[key] = x; var v = run(c); pts.push({ x: x, y: outs.map(function (o) { return typeof v[o] === 'number' ? v[o] : null; }) }); }
    return pts;
  }
  function start() { var v = {}; APP.fields.forEach(function (f) { v[f.key] = f.start === undefined ? null : f.start; }); return v; }
  function withScenario(input, s) { var c = copy(input); for (var k in s.values) c[k] = s.values[k]; return c; }
  return { run: run, verdict: verdict, blanks: blanks, deps: deps, fill: fill, show: show, unitOf: unitOf, flips: flips, solve: solve, sweep: sweep, start: start, withScenario: withScenario, textRefs: textRefs, range: range };
}
`

export type Values = Record<string, number | boolean | string | null | undefined>
export interface VerdictState { state: 'need' | 'unknown' | 'ok'; missing: string[]; index: number }
export interface Flip { key: string; dir: 1 | -1 | 0; at: number | boolean; to: number; far: number }
export interface DecisionCore {
  run: (v: Values) => Record<string, number | boolean | null>
  verdict: (v: Record<string, number | boolean | null>) => VerdictState
  blanks: (src: string, v: Values) => string[]
  deps: (src: string) => string[]
  fill: (text: string, v: Values) => string
  show: (key: string, v: unknown) => string
  unitOf: (key: string) => { unit: string; dp?: number }
  flips: (v: Values) => Flip[]
  solve: (v: Values, b: { field: string; output: string; target: string }) => number | null
  sweep: (v: Values, key: string, outs: string[], n: number) => { x: number; y: (number | null)[] }[]
  start: () => Values
  withScenario: (v: Values, s: { values: Record<string, number | boolean> }) => Values
  textRefs: (t: string) => string[]
  range: (f: { min?: number; max?: number }) => [number, number]
}

let make: ((app: ToolAppSpec) => DecisionCore) | null = null
/** The SAME source the page runs, compiled once on the server. Our own constant code, never model text. */
export function decisionCore(app: ToolAppSpec): DecisionCore {
  if (!make) make = new Function(EXPR_SRC + FORMAT_SRC + DECISION_CORE_SRC + '\nreturn ariaDecision;')() as (a: ToolAppSpec) => DecisionCore // eslint-disable-line @typescript-eslint/no-implied-eval
  return make(app)
}
export type { CompiledExpr }
