// SIM-1 — the page of a decision tool. Fixed code, spliced into the ONE mini-app runtime (runtime.ts), so
// it shares that runtime's element builder, formatter, storage bridge and isolation (opaque origin, no
// network). It draws whatever layout the spec asks for and recalculates in the browser on every change:
// there is no AI call and no request after the page loads.

import type { Palette } from '../design/tokens'

export const DECISION_UI_SRC = `
  function decisionUi() {
    var D = APP.decision, core = ariaDecision(APP), input = core.start(), touched = {}, scenario = null, redraw = [], F = {}, O = {}, controls = {};
    APP.fields.forEach(function (f) { F[f.key] = f; }); APP.outputs.forEach(function (o) { O[o.key] = o; });
    function label(k) { return (F[k] || O[k] || { label: k }).label; }
    function list(a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
    function dateAu(s) { return s ? String(s).slice(0, 10).split('-').reverse().join('/') : ''; }
    function svg(tag, attrs, text) { var e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (var k in attrs) e.setAttribute(k, attrs[k]); if (text != null) e.textContent = text; return e; }

    // The answer. The first line stays in view while the inputs below it are moved.
    var bar = el('div', { cls: 'vbar' }), says = el('div', { cls: 'vsay', role: 'status', 'aria-live': 'polite' });
    function drawVerdict(v, r) {
      var rule = r.index >= 0 ? D.verdict[r.index] : null, ok = r.state === 'ok';
      var tone = ok ? rule.tone : 'wait', p = v[D.primary];
      bar.className = 'vbar ' + tone; bar.innerHTML = '';
      bar.appendChild(el('strong', { cls: 'va', text: ok ? rule.answer : r.state === 'need' ? 'Needs your numbers' : 'Can\\u2019t be worked out' }));
      if (ok && O[D.primary]) bar.appendChild(el('span', { cls: 'vp' }, [el('small', { text: label(D.primary) }), el('b', { text: core.show(D.primary, p) })]));
      says.textContent = ok ? core.fill(rule.text, v)
        : r.state === 'need' ? 'Fill in ' + list(r.missing.map(function (k) { return '\\u201c' + label(k) + '\\u201d'; })) + ' and this answers your question. ' + (r.missing.length > 1 ? 'They are' : 'It is') + ' not in your records.'
        : 'With these values ' + (r.missing.length ? '\\u201c' + label(r.missing[0]) + '\\u201d' : 'the result') + ' can\\u2019t be worked out. Try changing an input.';
      var go = r.state === 'need' && document.getElementById('d_' + r.missing[0]);
      if (go) { var b = el('button', { type: 'button', cls: 'lnk', text: 'Go to the first one' }); b.addEventListener('click', function () { go.scrollIntoView({ block: 'center' }); go.focus({ preventScroll: true }); }); says.appendChild(el('div', null, [b])); }
    }

    function tagFor(f) {
      var v = input[f.key], blank = v === null || v === undefined;
      if (f.source && f.source.key !== 'owner' && v !== f.start) return { t: 'Changed by you. Your records say ' + core.show(f.key, f.start) + '.', c: 'you', reset: true };
      if (f.source && f.source.key === 'owner') return v === f.start ? { t: 'From your message.', c: 'rec' } : { t: 'Changed by you.', c: 'you' };
      if (f.source) return { t: (f.source.estimated ? 'Estimate, please check: ' : 'From your records: ') + f.source.label + (f.source.as_of && !/\\d\\/\\d{4}/.test(f.source.label) ? ', as of ' + dateAu(f.source.as_of) : '') + '. ' + f.source.name + '.', c: f.source.estimated ? 'need' : 'rec' };
      if (blank) return f.optional ? { t: 'Counted as nothing until you fill it in.', c: 'you' } : { t: 'Not in your records. Fill this in.', c: 'need' };
      if (touched[f.key]) return { t: 'Your number.', c: 'you' };
      return { t: f.role === 'lever' ? 'The choice you are weighing. Move it.' : 'What-if, not a fact about your business. Change it.', c: 'what' };
    }
    function set(k, v, from) {
      input[k] = v; touched[k] = 1; scenario = null; paint(from); save();
    }
    function control(f) {
      var id = 'd_' + f.key, tag = el('span', { cls: 'tag', id: id + '_t' }), wrap;
      if (f.type === 'checkbox') {
        var box = el('input', { id: id, type: 'checkbox', 'aria-describedby': id + '_t' });
        box.addEventListener('change', function () { set(f.key, box.checked); });
        wrap = el('div', { cls: 'din chkd' }, [el('label', { 'for': id, cls: 'dl' }, [box, el('span', { text: f.label })]), f.help ? el('span', { cls: 'fh', text: f.help }) : null, tag]);
        controls[f.key] = function () { box.checked = !!input[f.key]; var t = tagFor(f); tag.textContent = t.t; tag.className = 'tag ' + t.c; };
        return wrap;
      }
      var r = core.range(f), num = el('input', { id: id, type: 'number', inputmode: r[0] < 0 ? 'text' : 'decimal', step: 'any', 'aria-describedby': id + '_t', placeholder: 'fill in' });
      var sl = el('input', { type: 'range', min: r[0], max: r[1], step: f.step || 'any', 'aria-label': f.label + ' slider' });
      var reset = el('button', { type: 'button', cls: 'lnk', text: 'Use my records' });
      reset.addEventListener('click', function () { input[f.key] = f.start; delete touched[f.key]; scenario = null; paint(); save(); });
      num.addEventListener('input', function () { var n = parseFloat(num.value); set(f.key, num.value === '' || !isFinite(n) ? null : n, num); });
      sl.addEventListener('input', function () { set(f.key, parseFloat(sl.value), sl); });
      var pre = f.type === 'money' ? 'A$' : '', post = f.type === 'percent' ? '%' : '';
      wrap = el('div', { cls: 'din' }, [
        el('div', { cls: 'dtop' }, [el('label', { 'for': id, cls: 'dl', text: f.label }), el('span', { cls: 'dnum' }, [pre ? el('i', { text: pre }) : null, num, post ? el('i', { text: post }) : null])]),
        sl, f.help ? el('span', { cls: 'fh', text: f.help }) : null, el('span', { cls: 'tline' }, [tag, reset])]);
      controls[f.key] = function (from) {
        var v = input[f.key], blank = v === null || v === undefined;
        if (from !== num) num.value = blank ? '' : String(Math.round(v * 10000) / 10000);
        if (from !== sl) { if (!blank && v > parseFloat(sl.max)) sl.max = v; if (!blank && v < parseFloat(sl.min)) sl.min = v; sl.value = blank ? r[0] : v; }
        sl.className = blank ? 'blank' : '';
        var t = tagFor(f); tag.textContent = t.t; tag.className = 'tag ' + t.c; reset.style.display = t.reset ? '' : 'none';
        wrap.className = 'din' + (t.c === 'need' && blank ? ' needs' : '');
      };
      return wrap;
    }

    function niceStep(span, n) { var raw = span / n, p = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10)), m = raw / p; return (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p; }
    function tick(v, unit) { var a = Math.abs(v), s = a >= 1e6 ? Math.round(a / 1e5) / 10 + 'm' : a >= 1e4 ? Math.round(a / 100) / 10 + 'k' : String(Math.round(a * 100) / 100); return (v < 0 ? '-' : '') + (unit === 'AUD' ? 'A$' : '') + s + (unit === 'percent' ? '%' : ''); }
    var INKS = CHART.series, DASH = ['', '7 4', '2 4'];

    function lineChart(c) {
      var host = el('div', { cls: 'chart' }), read = el('p', { cls: 'read' }), at = null;
      function draw() {
        host.innerHTML = '';
        var need = c.series.reduce(function (a, k) { core.blanks(k, core.run(input)).forEach(function (b) { if (b !== c.x && a.indexOf(b) < 0) a.push(b); }); return a; }, []);
        if (need.length) { read.textContent = ''; host.appendChild(el('p', { cls: 'empty', text: 'Fill in ' + list(need.map(label)) + ' to draw this.' })); return; }
        var W = Math.max(260, host.clientWidth || 320), H = 210, L = 58, R = 12, T = 12, B = 40, pts = core.sweep(input, c.x, c.series, 60), xu = core.unitOf(c.x).unit, yu = core.unitOf(c.series[0]).unit;
        var ys = []; pts.forEach(function (p) { p.y.forEach(function (y) { if (y !== null) ys.push(y); }); });
        if (!ys.length) { read.textContent = ''; host.appendChild(el('p', { cls: 'empty', text: 'This can\\u2019t be drawn with these values.' })); return; }
        var lo = Math.min.apply(null, ys.concat([0])), hi = Math.max.apply(null, ys.concat([0])); if (hi === lo) hi = lo + 1;
        var st = niceStep(hi - lo, 4); lo = Math.floor(lo / st) * st; hi = Math.ceil(hi / st) * st;
        var x0 = pts[0].x, x1 = pts[pts.length - 1].x;
        function X(x) { return L + (x - x0) / ((x1 - x0) || 1) * (W - L - R); } function Y(y) { return T + (hi - y) / (hi - lo) * (H - T - B); }
        var s = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, role: 'img', 'aria-label': c.title });
        for (var g = lo; g <= hi + st / 2; g += st) { var z = Math.abs(g) < st / 1000; s.appendChild(svg('line', { x1: L, x2: W - R, y1: Y(g), y2: Y(g), stroke: z ? CHART.muted : CHART.rule, 'stroke-width': 1 })); s.appendChild(svg('text', { x: L - 6, y: Y(g) + 4, 'text-anchor': 'end', 'class': 'ax' }, tick(z ? 0 : g, yu))); }
        [0, 0.5, 1].forEach(function (q) { s.appendChild(svg('text', { x: X(x0 + (x1 - x0) * q), y: H - B + 16, 'text-anchor': q === 0 ? 'start' : q === 1 ? 'end' : 'middle', 'class': 'ax' }, tick(x0 + (x1 - x0) * q, xu))); });
        s.appendChild(svg('text', { x: L + (W - L - R) / 2, y: H - 6, 'text-anchor': 'middle', 'class': 'ax' }, fit(label(c.x), W - L - R)));
        c.series.forEach(function (k, i) {
          var d = '', pen = false; pts.forEach(function (p) { if (p.y[i] === null) { pen = false; return; } d += (pen ? 'L' : 'M') + X(p.x).toFixed(1) + ' ' + Y(p.y[i]).toFixed(1); pen = true; });
          s.appendChild(svg('path', { d: d, fill: 'none', stroke: INKS[i], 'stroke-width': 2.5, 'stroke-dasharray': DASH[i], 'stroke-linejoin': 'round' }));
        });
        var cur = input[c.x], mark = svg('g', {}); s.appendChild(mark);
        function show(x) {
          mark.textContent = '';
          if (x === null || x === undefined) { read.textContent = 'Slide along the chart to read it.'; return; }
          x = Math.min(x1, Math.max(x0, x));
          var v = core.sweep(input, c.x, c.series, 0) && one(x);
          mark.appendChild(svg('line', { x1: X(x), x2: X(x), y1: T, y2: H - B, stroke: CHART.ink, 'stroke-width': 1, 'stroke-dasharray': '3 3' }));
          c.series.forEach(function (k, i) { if (typeof v[k] === 'number') mark.appendChild(svg('circle', { cx: X(x), cy: Y(v[k]), r: 5, fill: INKS[i], stroke: CHART.paper, 'stroke-width': 2 })); });
          read.textContent = label(c.x) + ' ' + core.show(c.x, x) + (at === null ? ' (now)' : '') + ': ' + c.series.map(function (k) { return label(k) + ' ' + core.show(k, v[k]); }).join(', ') + '.';
        }
        function one(x) { var t = {}; for (var k in input) t[k] = input[k]; t[c.x] = x; return core.run(t); }
        s.addEventListener('pointermove', function (e) { var b = s.getBoundingClientRect(); at = x0 + ((e.clientX - b.left) * W / b.width - L) / (W - L - R) * (x1 - x0); show(at); });
        s.addEventListener('pointerleave', function () { at = null; show(cur); });
        host.appendChild(s); show(cur);
      }
      redraw.push(draw);
      return el('figure', null, [el('figcaption', { text: c.title }), c.series.length > 1 ? legend(c.series) : null, host, read]);
    }
    function fit(t, w) { var n = Math.floor(w / 6.2); return t.length > n ? t.slice(0, n - 1) + '\\u2026' : t; }
    function legend(keys) { return el('div', { cls: 'lg' }, keys.map(function (k, i) { var s = svg('svg', { width: 26, height: 10, 'aria-hidden': 'true' }); s.appendChild(svg('line', { x1: 0, x2: 26, y1: 5, y2: 5, stroke: INKS[i], 'stroke-width': 2.5, 'stroke-dasharray': DASH[i] })); return el('span', null, [s, el('span', { text: label(k) })]); })); }

    function barChart(c) {
      var host = el('div', { cls: 'bars' });
      redraw.push(function (v) {
        host.innerHTML = '';
        var vals = c.series.map(function (k) { return typeof v[k] === 'number' ? v[k] : null; }), known = vals.filter(function (x) { return x !== null; });
        var lo = Math.min.apply(null, known.concat([0])), hi = Math.max.apply(null, known.concat([0])), span = (hi - lo) || 1;
        c.series.forEach(function (k, i) {
          var x = vals[i], fillEl = el('i', { cls: x !== null && x < 0 ? 'neg' : '' });
          if (x !== null) { fillEl.style.left = (Math.min(0, x) - lo) / span * 100 + '%'; fillEl.style.width = Math.abs(x) / span * 100 + '%'; }
          var zero = el('u'); zero.style.left = -lo / span * 100 + '%';
          host.appendChild(el('div', { cls: 'brow' }, [el('div', { cls: 'bl' }, [el('span', { text: label(k) }), el('b', { cls: x === null ? 'unknown' : '', text: core.show(k, x) })]), el('div', { cls: 'bt' }, [fillEl, zero])]));
        });
      });
      return el('figure', null, [el('figcaption', { text: c.title }), host]);
    }

    function scenarioBlock() {
      var row = el('div', { cls: 'chips', role: 'group', 'aria-label': 'What-if presets' }), note = el('p', { cls: 'fh' });
      D.scenarios.forEach(function (s) {
        var b = el('button', { type: 'button', cls: 'chip', text: s.label });
        b.addEventListener('click', function () { input = core.withScenario(input, s); for (var k in s.values) delete touched[k]; scenario = s.key; paint(); save(); });
        row.appendChild(b); redraw.push(function () { b.setAttribute('aria-pressed', scenario === s.key ? 'true' : 'false'); });
      });
      redraw.push(function () { var s = D.scenarios.filter(function (x) { return x.key === scenario; })[0]; note.textContent = s ? (s.note ? s.note.replace(/[.\\s]*$/, '. ') : '') + 'These are what-if values, not your records.' : 'Tap one to try a set of what-if values. Your recorded numbers stay as they are.'; });
      return el('div', null, [row, note]);
    }
    function compareBlock() {
      var body = el('tbody');
      redraw.push(function () {
        body.innerHTML = '';
        [{ label: 'As set now', v: input }].concat(D.scenarios.map(function (s) { return { label: s.label, v: core.withScenario(input, s) }; })).forEach(function (r) {
          var v = core.run(r.v), a = core.verdict(v);
          body.appendChild(el('tr', null, [el('th', { scope: 'row', text: r.label }), el('td', { text: a.state === 'ok' ? D.verdict[a.index].answer : 'Needs your numbers' }), el('td', { cls: 'n', text: core.show(D.primary, v[D.primary]) })]));
        });
      });
      return el('table', { cls: 'cmp' }, [el('thead', null, [el('tr', null, [el('th', { text: 'What-if' }), el('th', { text: 'Answer' }), el('th', { cls: 'n', text: label(D.primary) })])]), body]);
    }
    function breakevenBlock() {
      var ul = el('ul', { cls: 'chg' });
      redraw.push(function () {
        ul.innerHTML = '';
        D.breakeven.forEach(function (b) {
          var others = core.blanks(b.output, core.run(input)).filter(function (k) { return k !== b.field; }), x = others.length ? null : core.solve(input, b), f = F[b.field], r = core.range(f);
          ul.appendChild(el('li', null, [el('span', { text: b.label }), el('b', { cls: x === null ? 'unknown' : '', text: x !== null ? core.show(b.field, Math.round(x * (core.unitOf(b.field).unit === 'number' ? 10 : 100)) / (core.unitOf(b.field).unit === 'number' ? 10 : 100)) : others.length ? 'needs ' + list(others.map(label)) : 'never, between ' + core.show(b.field, r[0]) + ' and ' + core.show(b.field, r[1]) })]));
        });
      });
      return ul;
    }
    var changesTimer = null;
    function changesBlock() {
      var box = el('div');
      function draw() {
        box.innerHTML = '';
        var r = core.verdict(core.run(input));
        if (r.state !== 'ok') { box.appendChild(el('p', { cls: 'empty', text: 'This fills in once there is an answer.' })); return; }
        var fl = core.flips(input).slice(0, 5), ul = el('ul', { cls: 'chg say' });
        fl.forEach(function (x) {
          var f = F[x.key], to = D.verdict[x.to].answer;
          var t = f.type === 'checkbox' ? (x.at ? 'If \\u201c' + f.label + '\\u201d applies' : 'Without \\u201c' + f.label + '\\u201d') : f.label + ' at ' + core.show(x.key, x.at) + (x.dir > 0 ? ' or more' : ' or less') + ' (now ' + core.show(x.key, input[x.key] == null ? 0 : input[x.key]) + ')';
          ul.appendChild(el('li', null, [el('span', { text: t }), el('b', { text: '\\u2192 ' + to })]));
        });
        box.appendChild(fl.length ? ul : el('p', { cls: 'empty', text: 'No single input, moved anywhere in its range, changes this answer.' }));
      }
      redraw.push(function () { if (changesTimer) clearTimeout(changesTimer); changesTimer = setTimeout(draw, 90); });
      return box;
    }

    var TITLES = { scenarios: 'Try a what-if', compare: 'Side by side', breakeven: 'Break-even', changes: 'What would change the answer' };
    var body = el('div', { cls: 'dbody' });
    D.layout.forEach(function (b) {
      var inner = b.block === 'text' ? el('p', { cls: 'dtext', text: b.text })
        : b.block === 'inputs' ? el('div', { cls: 'dins' }, b.keys.map(function (k) { return control(F[k]); }))
        : b.block === 'numbers' ? el('div', { cls: 'outs' }, b.keys.map(function (k) { var n = el('div', { cls: 'ov' }); redraw.push(function (v) { n.textContent = core.show(k, v[k]); n.className = 'ov' + (v[k] === null ? ' unknown' : ''); }); return el('div', { cls: 'out' }, [el('div', { cls: 'ol', text: label(k) }), n]); }))
        : b.block === 'chart' ? (D.charts[b.chart].type === 'bars' ? barChart(D.charts[b.chart]) : lineChart(D.charts[b.chart]))
        : b.block === 'scenarios' ? scenarioBlock() : b.block === 'compare' ? compareBlock() : b.block === 'breakeven' ? breakevenBlock() : changesBlock();
      var title = b.title || TITLES[b.block];
      body.appendChild(el('section', { cls: 'dsec ' + b.block }, [title ? el('h2', { text: title }) : null, inner]));
    });

    function paint(from) {
      var v = core.run(input); drawVerdict(v, core.verdict(v));
      for (var k in controls) controls[k](from);
      redraw.forEach(function (f) { f(v); });
    }
    // The owner's own numbers are kept with the tool (when Aria is hosting it).
    var saveTimer = null;
    function save() {
      if (!hosted) return; if (saveTimer) clearTimeout(saveTimer);
      saveTimer = setTimeout(function () { var out = {}; for (var k in input) if (touched[k]) out[k] = input[k] === undefined ? null : input[k]; kv('put', { key: 'state', value: out }).catch(function () { status.textContent = 'Your changes could not be saved, but the tool still works.'; }); }, 1500);
    }
    root.appendChild(el('h1', { text: APP.title }));
    if (APP.purpose) root.appendChild(el('p', { cls: 'purpose', text: APP.purpose }));
    root.appendChild(bar); root.appendChild(says); root.appendChild(body);
    var again = el('button', { type: 'button', cls: 'btn ghost', text: 'Start again from my records' });
    again.addEventListener('click', function () { input = core.start(); touched = {}; scenario = null; paint(); save(); });
    root.appendChild(again); root.appendChild(status);
    paint(); drawVerdict(core.run(input), core.verdict(core.run(input)));
    var rs = null, lastW = window.innerWidth; window.addEventListener('resize', function () { if (window.innerWidth === lastW) return; lastW = window.innerWidth; if (rs) clearTimeout(rs); rs = setTimeout(function () { paint(); }, 120); });
    if (window.parent === window) { hosted = false; return; }
    kv('list').then(function (d) {
      var e = ((d && d.entries) || []).filter(function (x) { return x.key === 'state'; })[0]; if (!e || Object.keys(touched).length) return;
      for (var k in e.value) if (F[k]) { input[k] = e.value[k]; touched[k] = 1; }
      paint();
    }).catch(function () { hosted = false; });
  }
`

export function decisionCss(p: Palette): string {
  return `
#app{padding-bottom:20px}.purpose{margin-bottom:14px}
.vbar{position:sticky;top:0;z-index:5;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px;border-radius:12px;background:${p.primary};color:${p.onPrimary};min-height:56px}
.vbar.warn{background:#7A4306;color:#fff}.vbar.bad{background:#8F1D14;color:#fff}.vbar.wait,.vbar.neutral{background:${p.ink};color:${p.paper}}
.va{font-family:${p.displayFont};font-style:italic;font-size:21px;line-height:1.15;min-width:0;overflow-wrap:anywhere}.vp{text-align:right;flex:0 1 auto;min-width:0;max-width:55%}.vp small{display:block;font-size:12px;line-height:1.25}.vp b{font-size:18px;font-variant-numeric:tabular-nums;white-space:nowrap}
.vsay{padding:12px 2px 0;font-size:16px;line-height:1.5}
.dsec{margin-top:22px}.dsec h2{margin:0 0 10px;font-size:15px;letter-spacing:0;text-transform:none;color:${p.ink}}.dtext{color:${p.muted}}
.dins{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:12px 22px}
.din{border-top:1px solid ${p.rule};padding:10px 0 4px;min-width:0}.din.needs .dnum input{border-color:${p.warn};box-shadow:0 0 0 1px ${p.warn}}
.dtop{display:flex;align-items:center;justify-content:space-between;gap:10px}.dl{font-weight:600;font-size:14px;line-height:1.3;min-width:0;overflow-wrap:anywhere}
.dnum{display:flex;align-items:center;gap:4px;flex:0 0 auto}.dnum i{font-style:normal;color:${p.muted};font-size:14px}.dnum input{width:104px;text-align:right;font-variant-numeric:tabular-nums;font-size:16px;padding:8px 10px}
input[type=range]{width:100%;min-height:44px;padding:0;border:none;background:transparent;accent-color:${p.primary};display:block}input[type=range].blank{opacity:.45}
.tline{display:flex;align-items:center;flex-wrap:wrap;gap:2px 10px}.tag{font-size:12.5px;line-height:1.4;color:${p.muted}}.tag.need{color:${p.warn};font-weight:600}.fh{display:block;font-size:12.5px;line-height:1.4;margin-bottom:4px}
.lnk{border:none;background:none;color:${p.primary};text-decoration:underline;font:inherit;font-size:13px;min-height:44px;padding:0 4px;cursor:pointer}
.chkd .dl{display:flex;align-items:center;gap:12px;min-height:44px}.chkd input{width:24px;height:24px;min-height:24px;flex:0 0 24px;padding:0;accent-color:${p.primary}}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:8px}.chip{min-height:44px;padding:8px 16px;border-radius:22px;border:1px solid ${p.muted};background:transparent;color:${p.ink};font:inherit;font-size:14px;font-weight:600;cursor:pointer}.chip[aria-pressed=true]{background:${p.primary};border-color:${p.primary};color:${p.onPrimary}}
.dsec .outs{margin:0;grid-template-columns:repeat(auto-fit,minmax(140px,1fr))}.dsec .out{border-top:none;min-width:0}.dsec .ol{font-size:12.5px;letter-spacing:0;text-transform:none;line-height:1.3;margin-bottom:4px}.dsec .ov{font-size:21px;overflow-wrap:anywhere}
figure{margin:0}figcaption{font-weight:600;font-size:14px;margin-bottom:6px}.chart{width:100%;overflow:hidden;touch-action:pan-y}.chart svg{display:block;max-width:100%}.ax{font-size:11.5px;fill:${p.muted};font-family:${p.bodyFont}}
.read{font-size:13px;color:${p.muted};min-height:38px;margin-top:4px}.empty{color:${p.muted};font-size:14px;padding:12px 0}.lg{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:13px;margin-bottom:6px}.lg>span{display:inline-flex;align-items:center;gap:6px}
.brow{margin-bottom:10px}.bl{display:flex;justify-content:space-between;gap:10px;font-size:14px}.bl span{min-width:0;overflow-wrap:anywhere}.bl b{font-variant-numeric:tabular-nums;white-space:nowrap}.bt{position:relative;height:14px;background:${p.surface};margin-top:4px}.bt i{position:absolute;top:0;bottom:0;background:${p.primary}}.bt i.neg{background:#B42318}.bt u{position:absolute;top:-2px;bottom:-2px;width:1px;background:${p.muted}}
.cmp{table-layout:fixed}.cmp th,.cmp td{white-space:normal;overflow-wrap:anywhere;font-size:13.5px;text-transform:none;letter-spacing:0;padding:10px 6px;vertical-align:top}.cmp tbody th{color:${p.ink};border-bottom:1px solid ${p.rule};font-weight:600}.cmp .n{text-align:right;font-variant-numeric:tabular-nums}
.chg{list-style:none}.chg li{display:flex;justify-content:space-between;gap:14px;padding:10px 0;border-top:1px solid ${p.rule};font-size:14px}.chg span{min-width:0;flex:1 1 60%;overflow-wrap:anywhere}.chg b{flex:0 1 auto;max-width:48%;text-align:right;font-variant-numeric:tabular-nums}
.unknown{font-size:inherit}.dsec .ov.unknown{font-size:16px}
button:focus-visible,input:focus-visible{outline:3px solid ${p.accent};outline-offset:2px}`
}
