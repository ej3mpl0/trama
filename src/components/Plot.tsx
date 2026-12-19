import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { scaleLinear } from 'd3-scale'
import { line } from 'd3-shape'
import { ChartNoAxesColumn, ChartSpline, ChartColumnIncreasing, SlidersHorizontal } from 'lucide-react'
import { type Plot as Data, type QueryCard, type Row, type Column, numeric } from '../model'
import { tickLabels, formatValue, pretty, compact } from '../lib/format'
import { derive, openEditor, useApp } from '../workspace'
import { useBox } from './UI'
import { useShallow } from 'zustand/react/shallow'
import { cellFilter } from '../lib/analysis'
import { maximum } from '../lib/contrast'

export const palette = {
  violet: '#6951af',
  teal: '#187d71',
  blue: '#355c93',
  coral: '#d65026',
  amber: '#ad7112',
}
export const textFor = (color: string) =>
  color === palette.coral
    ? '#a83716'
    : color === palette.teal
      ? '#106c5c'
      : color === palette.amber
        ? '#824e07'
        : color
export const palettes = {
  violet: 'Violet',
  teal: 'Teal',
  blue: 'Blue',
  coral: 'Vermilion',
  amber: 'Amber',
}
function roundedBar(x: number, y: number, width: number, height: number, positive: boolean) {
  const r = Math.min(1.7, width / 3, height)
  return positive
    ? 'M ' +
        x +
        ' ' +
        (y + height) +
        ' V ' +
        (y + r) +
        ' Q ' +
        x +
        ' ' +
        y +
        ' ' +
        (x + r) +
        ' ' +
        y +
        ' H ' +
        (x + width - r) +
        ' Q ' +
        (x + width) +
        ' ' +
        y +
        ' ' +
        (x + width) +
        ' ' +
        (y + r) +
        ' V ' +
        (y + height) +
        'Z'
    : 'M ' +
        x +
        ' ' +
        y +
        ' V ' +
        (y + height - r) +
        ' Q ' +
        x +
        ' ' +
        (y + height) +
        ' ' +
        (x + r) +
        ' ' +
        (y + height) +
        ' H ' +
        (x + width - r) +
        ' Q ' +
        (x + width) +
        ' ' +
        (y + height) +
        ' ' +
        (x + width) +
        ' ' +
        (y + height - r) +
        ' V ' +
        y +
        'Z'
}

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
function tickLabel(s: string, name: string, sql: string, column?: Column) {
  if (/\bhour\s*\(/i.test(sql) && /^hour$/i.test(name) && /^\d{1,2}$/.test(s) && Number(s) < 24)
    return s.padStart(2, '0') + ':00'
  if (/\bmonth\s*\(/i.test(sql) && /^month$/i.test(name) && /^([1-9]|1[012])$/.test(s))
    return months[Number(s) - 1]
  return column?.type.startsWith('TIMESTAMP') ? s.replace(/ 00:00:00(\+00)?$/, '') : s
}
export function Plot({
  card,
  plot,
  columns,
  large = false,
}: {
  card: QueryCard
  plot: Data
  columns: Column[]
  large?: boolean
}) {
  const { points, x, y } = plot
  const box = useRef<HTMLDivElement>(null)
  const { width: w, height: h } = useBox(box)
  const xCol = columns.find((c) => c.name === x)
  const yCol = columns.find((c) => c.name === y)
  const sourceColumn = xCol?.origin
  const ready = useApp((s) => s.ready)
  const linked = useApp(
    useShallow((s) => {
      const values = new Map<string, string>()
      if (sourceColumn === undefined) return values
      for (const l of s.doc.links) {
        if (l.from !== card.id || l.filter?.op !== '=' || l.filter.column !== sourceColumn) continue
        const child = s.doc.cards.find((c) => c.id === l.to)
        const color =
          child?.type === 'query' && child.viz.kind !== 'table' && child.viz.color !== card.viz.color
            ? palette[child.viz.color]
            : palette.coral
        if (!values.has(l.filter.value) || l.to === s.selected) values.set(l.filter.value, color)
      }
      return values
    }),
  )
  const [index, hover] = useState<number>()
  const { index: highest, count: tied } = useMemo(() => maximum(points), [points])
  const bar = card.viz.kind === 'bar'
  const color = palette[card.viz.color]
  if (plot.status !== 'ok') {
    const Icon = bar ? ChartNoAxesColumn : ChartSpline
    return (
      <div className="query-message">
        <Icon size={23} />
        <p>{plot.message ?? 'No rows to plot.'}</p>
        {plot.status !== 'empty' && (
          <button className="btn outline small nodrag" onClick={() => openEditor(card.id, 'view')}>
            <SlidersHorizontal size={14} />
            Chart settings
          </button>
        )}
      </div>
    )
  }
  const n = points.length
  const vals = points.filter((p) => p[0] !== null && p[1] !== null).map((p) => Number(p[1]))
  let min = Math.min(...vals),
    max = Math.max(...vals)
  if (bar || (min > 0 && (max - min) / max > 0.45)) min = Math.min(min, 0)
  if (bar) max = Math.max(0, max)
  if (min === max) {
    min -= Math.abs(min || 1) * 0.15
    max += Math.abs(max || 1) * 0.15
  }
  const count = h > 315 ? 6 : h < 134 ? 3 : 4
  const showDirect = h >= 115
  const peak = Math.max(...vals)
  const scale = scaleLinear().domain([min, max]).nice(count)
  const ticks = scale.ticks(count)
  const yLabels = tickLabels(ticks)
  const L = Math.max(26, Math.ceil(Math.max(...yLabels.map((v) => v.length)) * 6.7) + 11)
  const R = bar ? 5 : 23,
    top = showDirect ? (bar ? 22 : 30) : 11,
    bottom = h - (showDirect && min < 0 && bar ? 43 : 29)
  const W = Math.max(1, w - L - R)
  const yScale = scale.range([bottom, top])
  const center = (i: number) => (bar ? L + ((i + 0.5) * W) / n : n === 1 ? L + W / 2 : L + (i * W) / (n - 1))
  const barW = Math.max(1, Math.min(80, (W / n) * (n >= 12 ? 0.74 : 0.64)))
  const gap = (r: Row) => r[0] === null || r[1] === null
  const stroke = line<Row>()
    .x((_, i) => center(i))
    .y((p) => yScale(Number(p[1])))
    .defined((p) => !gap(p))
  const labels = points.map((p) => tickLabel(p[0] ?? 'NULL', x, card.sql, xCol))
  // Two adjacent half-labels share a gap. A single long name need not
  // hide every other category. Lines put their endpoints on the axis ends.
  const intervals = bar ? n : Math.max(n - 1, 1)
  const gapWidth = W / intervals
  const charWidth = large ? 7.2 : 6.65
  const adjacent = labels.reduce(
    (widest, label, i) => (i ? Math.max(widest, (labels[i - 1].length + label.length) / 2) : widest),
    0,
  )
  const spacing = bar
    ? Math.max(40, Math.min(125, adjacent * charWidth + 5))
    : Math.max(30, Math.min(118, Math.max(...labels.map((t) => t.length)) * charWidth + 11))
  const stride = Math.max(1, Math.ceil(spacing / gapWidth))
  const maxLabel = Math.max(3, Math.floor(Math.min(W, stride * gapWidth) / (large ? 6.7 : 6.2)))
  const active = index !== undefined && index < n ? index : undefined
  const canDerive =
    ready &&
    sourceColumn !== undefined &&
    !large &&
    card.settings.filters.length < 32 &&
    !!cellFilter(xCol, '', false, card.settings.filters.length)
  const pick = (i: number) => {
    if (!canDerive || sourceColumn === undefined || !points[i]) return
    const filter = cellFilter(xCol, points[i][0], false, card.settings.filters.length)
    if (filter) derive(card.id, filter)
  }
  function navigation(e: KeyboardEvent) {
    if (
      e.key === 'ArrowRight' ||
      e.key === 'ArrowLeft' ||
      (horizontal && (e.key === 'ArrowUp' || e.key === 'ArrowDown'))
    ) {
      e.stopPropagation()
      e.preventDefault()
      const forward = e.key === 'ArrowRight' || e.key === 'ArrowDown'
      hover(Math.min(n - 1, Math.max(0, (active ?? (forward ? -1 : n)) + (forward ? 1 : -1))))
    }
    if (e.key === 'Enter' && active !== undefined && !e.ctrlKey && !e.metaKey) {
      e.preventDefault()
      e.stopPropagation()
      pick(active)
    }
    if (e.key === 'Escape') hover(undefined)
  }
  const val = (i: number, k: number) => {
    const col = k === 0 ? xCol : yCol,
      v = points[i][k]
    return v === null ? 'NULL' : col && numeric(col.type) ? formatValue(v, col) : v
  }
  const direct = (i: number) => {
    const exact = val(i, 1)
    if (exact.length * (large ? 8.1 : 7.25) < gapWidth - 4) return exact
    const value = Number(points[i][1])
    const short =
      Math.abs(value) >= 1000 && Math.abs(value) < 1e6
        ? String(Math.round(value / 1000)) + 'K'
        : compact(value)
    return short.length * (large ? 7.3 : 6.5) < gapWidth - 4 ? short : ''
  }
  const peakLabel = highest < 0 ? '' : (tied > 1 ? 'Max ×' + tied : labels[highest]) + ' · ' + val(highest, 1)
  const halfPeak = peakLabel.length * (large ? 4.1 : 3.75)
  const peakX = Math.min(w - halfPeak - 4, Math.max(L + halfPeak, center(highest)))
  const peakY = highest < 0 ? 0 : yScale(peak)
  const horizontal = bar && w < 445 && n <= 10 && h / n >= 19 && min >= 0 && max > 0
  const labelSize = w < 402 ? 7.5 : 8.6
  const labelSpace = Math.floor(Math.min(w * 0.34, Math.max(...labels.map((t) => t.length)) * labelSize + 13))
  const valueSpace = Math.floor(
    Math.min(w * 0.39, Math.max(...points.map((_, i) => val(i, 1).length)) * 7.6 + 16),
  )
  const rowSize = h / n
  const thickness = Math.min(rowSize * 0.59, 29)
  const info = plot.omitted || plot.limited || card.viz.agg !== 'none' || card.viz.limit
  return (
    <div className={'plot ' + (large ? 'large ' : '') + (canDerive ? 'actionable' : '')}>
      <div
        ref={box}
        className="plot-area nodrag"
        onMouseLeave={() => hover(undefined)}
        onBlur={() => hover(undefined)}
        onKeyDown={navigation}
        tabIndex={0}
        role="group"
        aria-label={
          pretty(y) +
          ' by ' +
          pretty(x) +
          ', ' +
          n +
          ' points. Use the arrow keys to explore.' +
          (canDerive ? ' Press Enter to branch.' : '')
        }
      >
        {h > 48 && w > 80 && (
          <svg
            className={horizontal ? 'horizontal' : undefined}
            width={w}
            height={h}
            viewBox={'0 0 ' + w + ' ' + h}
            role="img"
            aria-label={card.title}
          >
            {horizontal ? (
              points.map((p, i) => {
                const cy = (i + 0.5) * rowSize
                const name = labels[i]
                const maxChars = Math.max(2, Math.floor((labelSpace - 10) / (labelSize + 0.1)))
                const label =
                  Array.from(name).length <= maxChars
                    ? name
                    : Array.from(name)
                        .slice(0, maxChars - 1)
                        .join('') + '…'
                const branch = p[0] === null ? undefined : linked.get(p[0])
                const extent = Math.max(0, ((w - valueSpace - labelSpace) * Number(p[1])) / peak)
                const real = val(i, 1)
                const number =
                  real.length * 7.5 + 7 < valueSpace || p[1] === null ? real : compact(Number(p[1]))
                return (
                  <g key={i}>
                    <text
                      x="3"
                      y={cy}
                      dy=".34em"
                      textAnchor="start"
                      className={branch || active === i ? 'highlight' : ''}
                    >
                      {label}
                    </text>
                    {!gap(p) && (
                      <path
                        d={`M${labelSpace} ${cy - thickness / 2}h${extent}v${thickness}h${-extent}Z`}
                        fill={branch ?? color}
                        opacity={active !== undefined && active !== i ? 0.55 : 1}
                        data-linked={branch ? 'true' : undefined}
                      />
                    )}
                    <text
                      className="bar-figure"
                      style={branch ? { fill: textFor(branch) } : undefined}
                      x={w - 4}
                      y={cy}
                      dy=".34em"
                      textAnchor="end"
                      data-linked={!!branch}
                    >
                      {number}
                    </text>
                    <rect
                      x={0}
                      width={w}
                      y={i * rowSize}
                      height={rowSize}
                      fill="transparent"
                      onMouseMove={() => hover(i)}
                      onClick={(e) => {
                        if (canDerive) {
                          e.stopPropagation()
                          pick(i)
                        }
                      }}
                    />
                  </g>
                )
              })
            ) : (
              <>
                {ticks.map((v, i) => (
                  <g key={i}>
                    <line
                      x1={L}
                      x2={L + W}
                      y1={yScale(v)}
                      y2={yScale(v)}
                      stroke={v === 0 ? '#c1c9c4' : '#e1e6e2'}
                      strokeDasharray={v === 0 ? undefined : '2 3'}
                      strokeWidth={1}
                    />
                    <text x={L - 10} y={yScale(v)} dy=".34em" textAnchor="end">
                      {yLabels[i]}
                    </text>
                  </g>
                ))}
                {bar ? (
                  points.map((p, i) => {
                    const cy = yScale(Number(p[1])),
                      b = yScale(0)
                    const branch = p[0] === null ? undefined : linked.get(p[0])
                    const value = showDirect ? direct(i) : ''
                    return gap(p) ? null : (
                      <g key={i}>
                        <path
                          d={roundedBar(
                            center(i) - barW / 2,
                            Math.min(b, cy),
                            barW,
                            Math.abs(cy - b),
                            cy <= b,
                          )}
                          fill={branch ?? color}
                          opacity={active !== undefined && active !== i ? 0.55 : 1}
                          data-linked={branch ? 'true' : undefined}
                        />
                        {value && (
                          <text
                            className="bar-figure"
                            style={branch ? { fill: textFor(branch) } : undefined}
                            x={center(i)}
                            y={cy + (cy <= b ? -7 : 15)}
                            textAnchor="middle"
                            data-linked={!!branch}
                          >
                            {value}
                          </text>
                        )}
                      </g>
                    )
                  })
                ) : (
                  <>
                    {showDirect && highest >= 0 && halfPeak * 2 < W - 8 && active === undefined && (
                      <g className="peak">
                        <line
                          x1={center(highest)}
                          x2={center(highest)}
                          y1={peakY - 12}
                          y2={bottom}
                          stroke={color}
                          opacity=".55"
                          strokeDasharray="3 4"
                        />
                        <text style={{ fill: textFor(color) }} x={peakX} y={peakY - 16} textAnchor="middle">
                          {peakLabel}
                        </text>
                      </g>
                    )}
                    <path
                      d={stroke(points) ?? ''}
                      stroke={color}
                      fill="none"
                      strokeWidth={large ? 3 : 2.5}
                      strokeLinecap="round"
                    />
                    {active !== undefined && (
                      <line
                        x1={center(active)}
                        y1={top}
                        x2={center(active)}
                        y2={bottom}
                        stroke={color}
                        strokeOpacity=".55"
                        strokeDasharray="4 4"
                      />
                    )}
                    {points.map(
                      (p, i) =>
                        !gap(p) &&
                        (n <= 32 || active === i || (points[i - 1] && gap(points[i - 1]))) && (
                          <circle
                            key={i}
                            cx={center(i)}
                            cy={yScale(Number(p[1]))}
                            r={active === i || highest === i ? 4.7 : n < 15 ? 3.3 : 2.45}
                            fill={active === i ? 'white' : (linked.get(p[0]!) ?? color)}
                            stroke={active === i ? color : 'white'}
                            strokeWidth={active === i ? 2.2 : highest === i ? 1.5 : 1.05}
                          />
                        ),
                    )}
                  </>
                )}
                {points.map((_, i) => {
                  if (i % stride !== 0 && !(i === n - 1 && !bar && ((i % stride) * W) / (n - 1) >= spacing))
                    return null
                  const label = labels[i]
                  // Keep Unicode code points intact at an ellipsis.
                  const chars = Array.from(label.slice(0, 2 * maxLabel + 2))
                  const text = chars.length > maxLabel ? chars.slice(0, maxLabel - 1).join('') + '…' : label
                  const half = (Math.min(maxLabel, chars.length) * charWidth) / 2
                  const cx = Math.min(w - half - 3, Math.max(half + 2, center(i)))
                  return (
                    <text
                      x={cx}
                      y={bottom + 21}
                      key={i}
                      textAnchor="middle"
                      className={active === i || linked.has(points[i][0]!) ? 'highlight' : ''}
                    >
                      {text}
                    </text>
                  )
                })}
                {points.map((_, i) => {
                  const x1 = i === 0 ? L - 3 : (center(i - 1) + center(i)) / 2,
                    x2 = i === n - 1 ? L + W + 3 : (center(i) + center(i + 1)) / 2
                  return (
                    <rect
                      key={i}
                      fill="transparent"
                      x={x1}
                      width={x2 - x1}
                      y="0"
                      height={h}
                      onMouseMove={() => hover(i)}
                      onClick={(e) => {
                        if (canDerive) {
                          e.stopPropagation()
                          pick(i)
                        }
                      }}
                    />
                  )
                })}
              </>
            )}
          </svg>
        )}
        {active !== undefined && (
          <div
            className="chart-tip"
            aria-live="polite"
            style={{
              left: horizontal
                ? labelSpace
                : Math.max(0, Math.min(w - 174, center(active) + (center(active) < w / 2 ? 14 : -181))),
              top: horizontal
                ? Math.max(0, Math.min(h - 90, active * rowSize + (active < n / 2 ? rowSize : -87)))
                : Math.max(0, Math.min(h - 90, Number(yScale(Number(points[active][1]))) - 28)),
            }}
          >
            <b>
              {pretty(x)} · {labels[active] !== points[active][0] ? labels[active] : val(active, 0)}
            </b>
            <span>
              <i style={{ background: linked.get(points[active][0]!) ?? color }} />
              {pretty(y)} <strong>{val(active, 1)}</strong>
            </span>
            {canDerive && <small>Branch with this filter</small>}
          </div>
        )}
      </div>
      {!!info && (
        <div className="plot-info">
          <ChartColumnIncreasing size={12} />
          {[
            card.viz.agg !== 'none' ? card.viz.agg.toUpperCase() + '(' + y + ') by ' + x : '',
            card.viz.limit ? 'Limit of ' + card.viz.limit + (plot.limited ? ' · reduced' : '') : '',
            plot.omitted ? plot.omitted + ' skipped due to nulls' : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
      )}
    </div>
  )
}
