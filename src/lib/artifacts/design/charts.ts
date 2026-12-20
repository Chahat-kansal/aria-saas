// BRAIN-8 P2 — charts as server-rendered SVG (Apache ECharts SSR: no DOM, no browser, no network).
//
// Every value plotted comes from the ledger (a table's numeric column, or ledger figures). Axis tick
// labels are plain compact numbers (no "$"), with the unit in the axis name, so the page's figure check
// only ever sees money that the ledger actually holds. A null value is a GAP in the series, never 0.

import type { ArtifactLedger, LedgerFigure, LedgerTable } from '../types'
import type { Palette } from './tokens'
import { formatDateAu } from './format'

export interface ChartInput {
  chart: 'bar' | 'line' | 'pie'
  labels: string[]
  values: (number | null)[]
  unitName: string
}

const COMPACT = new Intl.NumberFormat('en-AU', { notation: 'compact', maximumFractionDigits: 1 })

export function chartFromTable(t: LedgerTable, chart: ChartInput['chart'], x?: string, y?: string): ChartInput | null {
  const xCol = t.columns.find(c => c.key === x) ?? t.columns.find(c => c.unit === 'text' || c.unit === 'date')
  const yCol = t.columns.find(c => c.key === y && (c.unit === 'AUD' || c.unit === 'count' || c.unit === 'percent' || c.unit === 'hours'))
    ?? t.columns.find(c => c.unit === 'AUD') ?? t.columns.find(c => c.unit === 'count')
  if (!xCol || !yCol) return null
  const rows = t.rows.slice(0, 24)
  return {
    chart,
    labels: rows.map(r => { const v = r[xCol.key]; return v === null || v === undefined ? '—' : xCol.unit === 'date' ? formatDateAu(String(v)).slice(0, 5) : String(v).slice(0, 22) }),
    values: rows.map(r => { const v = r[yCol.key]; return typeof v === 'number' && Number.isFinite(v) ? v : null }),
    unitName: yCol.unit === 'AUD' ? 'AUD' : yCol.unit === 'percent' ? '%' : yCol.unit === 'hours' ? 'hours' : yCol.label,
  }
}

export function chartFromFigures(figs: LedgerFigure[], chart: ChartInput['chart']): ChartInput | null {
  if (!figs.length) return null
  const unit = figs[0]!.unit
  return {
    chart,
    labels: figs.map(f => f.label.replace(/^Revenue — |^Takings — /, '')),
    values: figs.map(f => (typeof f.value === 'number' && Number.isFinite(f.value) ? f.value : null)),
    unitName: unit === 'AUD' ? 'AUD' : unit === 'percent' ? '%' : unit,
  }
}

export function resolveChart(ledger: ArtifactLedger, b: { chart: 'bar' | 'line' | 'pie'; table?: string; x?: string; y?: string; figures?: string[] }): ChartInput | null {
  if (b.table && ledger.tables[b.table]) return chartFromTable(ledger.tables[b.table]!, b.chart, b.x, b.y)
  if (b.figures?.length) {
    const figs = b.figures.map(k => ledger.figures[k]).filter((f): f is LedgerFigure => !!f)
    // One unit per chart — mixing A$ and counts on one axis would mislead.
    const unit = figs[0]?.unit
    return chartFromFigures(figs.filter(f => f.unit === unit), b.chart)
  }
  return null
}

/** SVG string. Returns null when there is nothing honest to plot (every value unknown). */
export function renderChartSvg(input: ChartInput, p: Palette, size: { width: number; height: number }): string | null {
  if (!input.values.some(v => v !== null)) return null
  // Lazy require keeps echarts out of any bundle that never draws a chart.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const echarts = require('echarts') as typeof import('echarts')
  const c = echarts.init(null as never, null, { renderer: 'svg', ssr: true, width: size.width, height: size.height })
  try {
    const text = { color: p.muted, fontFamily: 'Inter, system-ui, sans-serif', fontSize: 12 }
    if (input.chart === 'pie') {
      c.setOption({
        animation: false, color: p.series, textStyle: text,
        series: [{
          type: 'pie', radius: ['42%', '70%'], center: ['50%', '52%'], itemStyle: { borderColor: p.paper, borderWidth: 2 },
          label: { color: p.ink, formatter: '{b}' },
          data: input.labels.map((l, i) => ({ name: l, value: input.values[i] })).filter(d => d.value !== null),
        }],
      })
    } else {
      c.setOption({
        animation: false, color: p.series, textStyle: text,
        grid: { left: 56, right: 18, top: 28, bottom: 40 },
        xAxis: { type: 'category', data: input.labels, axisLine: { lineStyle: { color: p.rule } }, axisTick: { show: false }, axisLabel: { color: p.muted, interval: 0, hideOverlap: true } },
        yAxis: {
          type: 'value', name: input.unitName, nameTextStyle: { color: p.muted, align: 'right' },
          splitLine: { lineStyle: { color: p.rule, type: 'dashed' } },
          axisLabel: { color: p.muted, formatter: (v: number) => COMPACT.format(v) },
        },
        series: [input.chart === 'line'
          ? { type: 'line', data: input.values, smooth: 0.3, symbolSize: 6, lineStyle: { width: 3, color: p.primary }, itemStyle: { color: p.primary }, areaStyle: { color: p.accent, opacity: 0.18 }, connectNulls: false }
          : { type: 'bar', data: input.values, barMaxWidth: 38, itemStyle: { color: p.primary, borderRadius: [5, 5, 0, 0] } }],
      })
    }
    return c.renderToSVGString()
  } finally {
    c.dispose()
  }
}
