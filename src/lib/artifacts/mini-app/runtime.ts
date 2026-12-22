// PARITY-8 P5 — the mini-app page: a FIXED runtime + the app's JSON spec. Pure; no I/O.
//
// Isolation (BRAIN-8 preview rules): the page runs in an iframe WITHOUT allow-same-origin (opaque
// origin: no cookies, no parent DOM, no Aria session) under the no-network CSP (connect-src 'none').
// It cannot call any API. Its only channel is postMessage to the Aria page that hosts it, which
// forwards exactly three operations — list / put / export — to /api/aria/mini-apps/<id>/kv, an API
// scoped to the signed-in owner's business AND to this one app id. Saved entries are append-only
// (a temperature or waste log is a record; nothing in the app can delete one).
//
// The only script is the fixed code below (plus the shared formula parser, expr.ts). The model's
// spec is embedded as JSON in a non-executing <script type="application/json"> block, escaped so it
// cannot close the tag.

import { EXPR_SRC } from './expr'
import type { ToolAppSpec } from './spec'
import { DECISION_CORE_SRC, FORMAT_SRC } from './decision-core'
import { DECISION_UI_SRC, decisionCss } from './decision-runtime'
import { NO_NETWORK_CSP } from '../preview'
import { esc } from '../design/format'
import type { Palette } from '../design/tokens'

export interface ToolAppPageContext {
  businessName: string | null
  palette: Palette
  /** The owner's products with their pos_products.price (null = no price set). */
  products: { id: string; name: string; price: number | null }[]
  /** When the products were read — printed so the owner knows how fresh the prices are. */
  productsAsOf: string | null
  logoUrl?: string | null
}

/** JSON safe inside <script type="application/json">: no "</script", no U+2028/2029 surprises. */
export function jsonForScript(v: unknown): string {
  return JSON.stringify(v).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
}

const RUNTIME_SRC = `
(function () {
  var APP = JSON.parse(document.getElementById('aria-app').textContent);
  var PRODUCTS = JSON.parse(document.getElementById('aria-products').textContent);
  var PRICES = {}; PRODUCTS.forEach(function (p) { PRICES[p.id] = p.price; });
  var NAMES = {}; PRODUCTS.forEach(function (p) { NAMES[p.id] = p.name; });
  var root = document.getElementById('app');
  var values = {}, groups = {}, compiled = {}, entries = [], pending = {}, seq = 0, hosted = true;
  function el(tag, attrs, kids) { var e = document.createElement(tag); if (attrs) for (var k in attrs) { if (k === 'text') e.textContent = attrs[k]; else if (k === 'cls') e.className = attrs[k]; else e.setAttribute(k, attrs[k]); } (kids || []).forEach(function (c) { if (c) e.appendChild(c); }); return e; }
  function comp(src) { if (!compiled[src]) compiled[src] = ariaExpr(src); return compiled[src]; }
  function env(extra) { var v = {}; for (var k in values) v[k] = values[k]; if (extra) for (var j in extra) v[j] = extra[j]; return { values: v, groups: groups, prices: PRICES }; }
  function readInput(f, input) {
    if (f.type === 'checkbox') return input.checked;
    var raw = input.value;
    if (raw === '') return null;
    if (f.type === 'number' || f.type === 'money' || f.type === 'temperature') { var n = parseFloat(raw); return isFinite(n) ? n : null; }
    return raw;
  }
  function fieldInput(f, store, onChange) {
    var id = 'f_' + f.key + '_' + (++seq), input;
    if (f.type === 'select' || f.type === 'product') {
      input = el('select', { id: id });
      input.appendChild(el('option', { value: '', text: f.type === 'product' ? 'Choose a product…' : 'Choose…' }));
      (f.type === 'product' ? PRODUCTS.map(function (p) { return { v: p.id, t: p.name + (p.price == null ? ' — price unknown' : ' — ' + money(p.price)) }; }) : (f.options || []).map(function (o) { return { v: o, t: o }; }))
        .forEach(function (o) { input.appendChild(el('option', { value: o.v, text: o.t })); });
    } else {
      var type = f.type === 'checkbox' ? 'checkbox' : f.type === 'date' ? 'date' : f.type === 'time' ? 'time' : (f.type === 'number' || f.type === 'money' || f.type === 'temperature') ? 'number' : 'text';
      input = el('input', { id: id, type: type });
      if (type === 'number') { input.setAttribute('inputmode', 'decimal'); input.setAttribute('step', 'any'); if (f.min != null) input.setAttribute('min', f.min); if (f.max != null) input.setAttribute('max', f.max); }
      if (f.type === 'date') input.value = new Date().toISOString().slice(0, 10);
      if (f.type === 'time') { var d = new Date(); input.value = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
    }
    store[f.key] = readInput(f, input);
    input.addEventListener(f.type === 'checkbox' || input.tagName === 'SELECT' ? 'change' : 'input', function () { store[f.key] = readInput(f, input); onChange(); });
    var unit = f.type === 'money' ? 'A$' : f.type === 'temperature' ? '°C' : '';
    return el('label', { cls: 'fld' + (f.type === 'checkbox' ? ' chk' : ''), 'for': id }, [el('span', { cls: 'fl', text: f.label + (f.required ? ' *' : '') + (unit ? ' (' + unit + ')' : '') }), input, f.help ? el('span', { cls: 'fh', text: f.help }) : null]);
  }
  var outBox = el('div', { cls: 'outs' }), ruleBox = el('div', { cls: 'rules' }), rowOutCells = [];
  function recompute() {
    rowOutCells.forEach(function (c) { var row = c.row; var v; try { v = comp(c.o.formula).evaluate(env(row)); } catch (e) { v = null; } row[c.o.key] = typeof v === 'number' ? v : v; c.node.textContent = fmt(v, c.o.unit, c.o.dp); });
    outBox.innerHTML = '';
    APP.outputs.forEach(function (o) { var v; try { v = comp(o.formula).evaluate(env()); } catch (e) { v = null; } values[o.key] = v; outBox.appendChild(el('div', { cls: 'out' }, [el('div', { cls: 'ol', text: o.label }), el('div', { cls: 'ov' + (v == null ? ' unknown' : ''), text: fmt(v, o.unit, o.dp) })])); });
    ruleBox.innerHTML = '';
    APP.rules.forEach(function (r) { var hit = false; try { hit = !!comp(r.when).evaluate(env()); } catch (e) { hit = false; } if (hit) ruleBox.appendChild(el('div', { cls: 'rule ' + r.tone, role: 'status', text: r.message })); });
  }
  function missing() { var m = []; APP.fields.forEach(function (f) { if (f.required && (values[f.key] === null || values[f.key] === '' || values[f.key] === undefined)) m.push(f.label); }); return m; }
  // ── storage bridge (postMessage to the hosting Aria page) ──
  function kv(op, payload) {
    return new Promise(function (resolve, reject) {
      var id = 'r' + (++seq) + '_' + Date.now();
      pending[id] = { resolve: resolve, reject: reject };
      try { window.parent.postMessage({ aria: 'mini-app-kv', id: id, op: op, payload: payload || null }, '*'); } catch (e) { delete pending[id]; reject(e); return; }
      setTimeout(function () { if (pending[id]) { delete pending[id]; reject(new Error('timeout')); } }, 8000);
    });
  }
  window.addEventListener('message', function (ev) {
    if (ev.source !== window.parent) return;
    var d = ev.data; if (!d || d.aria !== 'mini-app-kv-reply' || !pending[d.id]) return;
    var p = pending[d.id]; delete pending[d.id];
    if (d.ok) p.resolve(d.data); else p.reject(new Error(d.error || 'failed'));
  });
  var status = el('div', { cls: 'status', role: 'status' }), logBox = el('div', { cls: 'log' });
  function renderLog() {
    if (!APP.log.enabled) return;
    logBox.innerHTML = '';
    var sums = el('div', { cls: 'sums' });
    APP.log.summaries.forEach(function (s) {
      var vals = entries.map(function (e) { return e.value && typeof e.value[s.key] === 'number' ? e.value[s.key] : null; }).filter(function (v) { return v !== null; });
      var v = s.agg === 'count' ? entries.length : !vals.length ? null : s.agg === 'sum' ? vals.reduce(function (a, b) { return a + b; }, 0) : s.agg === 'avg' ? vals.reduce(function (a, b) { return a + b; }, 0) / vals.length : s.agg === 'min' ? Math.min.apply(null, vals) : Math.max.apply(null, vals);
      sums.appendChild(el('div', { cls: 'out' }, [el('div', { cls: 'ol', text: s.label }), el('div', { cls: 'ov' + (v == null ? ' unknown' : ''), text: s.agg === 'count' ? String(v) : fmt(v, s.unit) })]));
    });
    logBox.appendChild(el('h2', { text: 'Saved entries (' + entries.length + ')' }));
    if (APP.log.summaries.length) logBox.appendChild(sums);
    if (!entries.length) { logBox.appendChild(el('p', { cls: 'muted', text: 'Nothing saved yet.' })); return; }
    var cols = APP.log.columns, labels = {};
    APP.fields.concat(APP.outputs).forEach(function (f) { labels[f.key] = f; });
    var head = el('tr', null, [el('th', { text: 'When' })].concat(cols.map(function (c) { return el('th', { text: labels[c] ? labels[c].label : c }); })));
    var body = el('tbody');
    entries.slice().reverse().slice(0, 200).forEach(function (e) {
      body.appendChild(el('tr', null, [el('td', { text: new Date(e.at).toLocaleString('en-AU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) })].concat(cols.map(function (c) {
        var f = labels[c] || {}; var v = e.value ? e.value[c] : null;
        if (f.type === 'product' && v != null) v = NAMES[v] || v;
        return el('td', { text: fmt(v, f.unit || (f.type === 'money' ? 'AUD' : f.type === 'temperature' ? 'temperature' : null), f.dp) });
      }))));
    });
    logBox.appendChild(el('div', { cls: 'tw' }, [el('table', null, [el('thead', null, [head]), body])]));
  }
  function load() {
    kv('list').then(function (d) { entries = (d && d.entries) || []; status.textContent = ''; renderLog(); })
      .catch(function () { hosted = false; status.textContent = APP.log.enabled ? 'Saving is not available in this preview — open the app from Aria to save entries.' : ''; renderLog(); });
  }
  // ── build ──
  /*DECISION*/
  root.appendChild(el('h1', { text: APP.title }));
  if (APP.purpose) root.appendChild(el('p', { cls: 'purpose', text: APP.purpose }));
  var form = el('div', { cls: 'form' });
  APP.fields.forEach(function (f) { form.appendChild(fieldInput(f, values, recompute)); });
  root.appendChild(form);
  APP.groups.forEach(function (g) {
    groups[g.key] = [];
    var box = el('section', { cls: 'grp' }, [el('h2', { text: g.label })]);
    var rows = el('div', { cls: 'rows' });
    function addRow() {
      var row = {}; groups[g.key].push(row);
      var r = el('div', { cls: 'row' });
      g.fields.forEach(function (f) { r.appendChild(fieldInput(f, row, recompute)); });
      g.outputs.forEach(function (o) { var node = el('div', { cls: 'ov small' }); rowOutCells.push({ row: row, o: o, node: node }); r.appendChild(el('div', { cls: 'fld' }, [el('span', { cls: 'fl', text: o.label }), node])); });
      rows.appendChild(r); recompute();
    }
    for (var i = 0; i < Math.max(1, g.min_rows || 1); i++) addRow();
    box.appendChild(rows);
    box.appendChild(el('button', { type: 'button', cls: 'btn ghost', text: '+ Add ' + g.label.replace(/s$/, '').toLowerCase() }));
    box.lastChild.addEventListener('click', addRow);
    root.appendChild(box);
  });
  if (APP.outputs.length) root.appendChild(outBox);
  root.appendChild(ruleBox);
  if (APP.log.enabled) {
    var save = el('button', { type: 'button', cls: 'btn', text: APP.log.entry_label });
    save.addEventListener('click', function () {
      var m = missing(); if (m.length) { status.textContent = 'Fill in: ' + m.join(', '); return; }
      if (!hosted) { status.textContent = 'Saving is not available in this preview — open the app from Aria to save entries.'; return; }
      var value = {}; APP.log.columns.forEach(function (c) { var v = values[c]; value[c] = v === undefined ? null : v; });
      save.disabled = true; status.textContent = 'Saving…';
      kv('put', { key: 'log:' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), value: value })
        .then(function (d) { entries.push(d.entry); status.textContent = 'Saved.'; renderLog(); })
        .catch(function (e) { status.textContent = 'Not saved: ' + e.message; })
        .then(function () { save.disabled = false; });
    });
    root.appendChild(save);
  }
  root.appendChild(status);
  root.appendChild(logBox);
  recompute(); load();
})();
`

export function toolAppHtml(app: ToolAppSpec, ctx: ToolAppPageContext): string {
  const p = ctx.palette
  const decision = !!app.decision
  const css = `*{box-sizing:border-box;margin:0;padding:0}body{background:${p.paper};color:${p.ink};font:15px/1.5 ${p.bodyFont};-webkit-font-smoothing:antialiased}
#app{max-width:720px;margin:0 auto;padding:18px 16px 40px}.mast{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:${p.muted};margin-bottom:10px}
h1{font-family:${p.displayFont};font-style:italic;font-weight:600;font-size:28px;color:${p.primary};line-height:1.1;margin-bottom:6px}h2{font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:${p.muted};margin:18px 0 8px}
.purpose,.muted{color:${p.muted};margin-bottom:12px}.form,.row{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.row{padding:10px;border:1px solid ${p.rule};border-radius:12px;margin-bottom:8px;background:#fff}
.fld{display:flex;flex-direction:column;gap:4px;font-size:13px}.fl{color:${p.muted};font-weight:600}.fh{color:${p.muted};font-size:12px}
.fld.chk{flex-direction:row-reverse;justify-content:flex-end;align-items:center;gap:10px}
input,select{min-height:44px;padding:8px 12px;border:1px solid ${p.rule};border-radius:10px;font:inherit;background:#fff;color:${p.ink};width:100%}input[type=checkbox]{width:24px;min-height:24px}
.outs,.sums{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:16px 0}.out{background:${p.surface};border-radius:12px;padding:12px 14px;border-top:3px solid ${p.accent}}
.ol{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:${p.muted}}.ov{font-family:${p.displayFont};font-style:italic;font-weight:600;font-size:24px;color:${p.primary}}.ov.small{font-size:18px;min-height:44px;display:flex;align-items:center}
.unknown{color:${p.warn};font-size:16px}.rule{padding:10px 14px;border-radius:10px;margin:6px 0;font-weight:600;border-left:4px solid}.rule.warn{background:#FFF4E5;border-color:${p.warn};color:#5C3100}.rule.bad{background:#FDECEC;border-color:#B42318;color:#7A1A12}.rule.good{background:#E9F5EE;border-color:${p.good};color:#1E4D35}
.btn{min-height:44px;padding:10px 18px;border:none;border-radius:12px;background:${p.primary};color:${p.onPrimary};font:inherit;font-weight:600;cursor:pointer;margin:10px 0}.btn.ghost{background:transparent;color:${p.primary};border:1px dashed ${p.rule}}.btn:disabled{opacity:.5}
.status{min-height:20px;font-size:13px;color:${p.muted}}.tw{overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:13px}th{text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:${p.muted};border-bottom:1.5px solid ${p.primary};padding:6px}td{padding:6px;border-bottom:1px solid ${p.rule};white-space:nowrap}
.foot{margin-top:24px;font-size:11px;color:${p.muted}}` + (decision ? decisionCss(p) : '')
  // SIM-1 — a decision tool splices its page code into this same runtime and stops before the form below it.
  // String.replace with a function: the source contains "$&"-like sequences that a string would expand.
  const runtime = decision
    ? 'var CHART = ' + jsonForScript({ ink: p.ink, muted: p.muted, rule: p.rule, paper: p.paper, series: [p.primary, '#4A6FA5', '#A3552E'] }) + ';' + FORMAT_SRC + DECISION_CORE_SRC + RUNTIME_SRC.replace('/*DECISION*/', () => DECISION_UI_SRC + '\n  decisionUi(); return;')
    : FORMAT_SRC + RUNTIME_SRC
  const usesProducts = app.fields.some(f => f.type === 'product') || app.groups.some(g => g.fields.some(f => f.type === 'product'))
  const prices = usesProducts && ctx.productsAsOf ? 'Prices are from your product list as of ' + ctx.productsAsOf.slice(0, 10).split('-').reverse().join('/') + '.' : ''
  return '<!DOCTYPE html><html lang="en-AU"><head><meta charset="utf-8">'
    // The downloaded file carries the no-network rule itself, so it is as sealed on the owner's desktop as in Aria.
    + (decision ? '<meta http-equiv="Content-Security-Policy" content="' + NO_NETWORK_CSP + '">' : '') + '<meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(app.title) + '</title><style>' + css + '</style></head><body>'
    + '<div id="app"><div class="mast">' + (ctx.businessName ? esc(ctx.businessName) + ' · ' : '') + (decision ? 'Decision tool' : 'Tool') + '</div></div>'
    + '<div class="foot" style="max-width:720px;margin:0 auto;padding:0 16px 24px">' + esc(prices) + (app.gaps.length ? ' Not included: ' + esc(app.gaps.join('; ')) + '.' : '') + ' Made with Aria.</div>'
    + '<script type="application/json" id="aria-app">' + jsonForScript(app) + '</script>'
    + '<script type="application/json" id="aria-products">' + jsonForScript(usesProducts ? ctx.products : []) + '</script>'
    + '<script>' + EXPR_SRC + runtime + '</script></body></html>'
}
