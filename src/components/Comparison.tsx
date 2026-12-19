import { useMemo, useRef, useState } from 'react'
import { scaleLinear } from 'd3-scale'
import { line } from 'd3-shape'
import { ChartLine, Check, Columns2, Download, Table2 } from 'lucide-react'
import { useApp, dialog } from '../workspace'
import { filterText, type Row } from '../model'
import { formatValue, pretty, tickLabels, csv, filename, int } from '../lib/format'
import { palette, textFor } from './Plot'
import { branchIndex, alignPair, exactGap, maximum, type Pair } from '../lib/contrast'
import { download } from '../lib/assets'
import { Grid } from './Grid'
import { Modal, useBox } from './UI'

type Snapshot = ReturnType<typeof useApp.getState>
const snapshots = new WeakMap<
  Snapshot['doc']['cards'],
  WeakMap<Snapshot['runs'], ReturnType<typeof branchIndex>>
>()
function index(s: Snapshot) {
  const cards = s.doc.cards
  let cache = snapshots.get(cards)
  if (!cache) {
    cache = new WeakMap()
    snapshots.set(cards, cache)
  }
  let grouped = cache.get(s.runs)
  if (!grouped) {
    grouped = branchIndex(cards, s.runs)
    cache.set(s.runs, grouped)
  }
  return grouped
}
export function CompareButton({ id }: { id: string }) {
  const possible = useApp((s) => index(s)(id, true).length > 0)
  if (!possible) return null
  return (
    <button
      className="branch-btn compare-branches"
      title="Compare full results"
      aria-label="Compare branches"
      onClick={() => dialog({ kind: 'contrast', id })}
    >
      <Columns2 size={16} />
      <span>Compare</span>
    </button>
  )
}

const close = () => dialog()
export function Comparison({ id }: { id: string }) {
  const grouped = useApp(index)
  const peers = useMemo(() => grouped(id), [id, grouped])
  const [second, choose] = useState<string>()
  const pair = peers.find((p) => p.right.card.id === second) ?? peers[0]
  if (!pair)
    return (
      <Modal title="Comparison unavailable" close={close}>
        <p>Wait for both branches to finish with the same measure.</p>
      </Modal>
    )
  return <PairView key={pair.right.card.id} pair={pair} peers={peers} choose={choose} />
}
function PairView({ pair, peers, choose }: { pair: Pair; peers: Pair[]; choose: (id: string) => void }) {
  const standard = Number(pair.left.number) < Number(pair.right.number)
  const ordered: Pair = useMemo(
    () =>
      standard
        ? pair
        : {
            left: pair.right,
            right: pair.left,
            groups: [pair.groups[1], pair.groups[0]],
            common: pair.common,
          },
    [standard, pair],
  )
  const { left, right, groups } = ordered
  const colors = [palette[left.card.viz.color], palette[right.card.viz.color]]
  if (colors[1] === colors[0]) colors[1] = colors[0] === palette.blue ? palette.coral : palette.blue
  const source = useApp((s) => s.doc.source)
  const { rows, cols, labels } = useMemo(() => alignPair(ordered), [ordered])
  const [table, toggle] = useState(false)
  const [cursor, at] = useState<null | number>(null)
  const n = rows.length
  const ref = useRef<HTMLDivElement>(null)
  const { width: w, height: h } = useBox(ref, !table)
  const peaks = useMemo(() => [maximum(rows, 1), maximum(rows, 2)], [rows])
  const peakLabel = (i: number) => {
    const { index: best, count } = peaks[i]
    if (best < 0) return ''
    const v = rows[best][i + 1]!
    return (
      'Peak ' +
      formatValue(v, cols[i + 1]) +
      ' · ' +
      (count === 1 ? labels[best] : int(count) + (left.hourly ? ' hours' : ' points'))
    )
  }
  const selected = Math.max(0, Math.min(n - 1, cursor ?? peaks[standard ? 0 : 1].index))
  const gap = exactGap(rows[selected][1], rows[selected][2])
  const difference = gap
    ? gap.larger === null
      ? 'Same value'
      : formatValue(gap.value, left.y) + ' more in ' + (groups[gap.larger].value || "''")
    : ''
  const y = left.y.name === 'rows' ? right.y.name : left.y.name
  const utc = useMemo(
    () =>
      !!left.timeColumn &&
      source?.columns.some((c) => c.name === left.timeColumn && /WITH TIME ZONE|TIMESTAMPTZ/.test(c.type)),
    [source, left.timeColumn],
  )
  const title = pretty(y) + ' by ' + left.x.name + (utc ? ' (UTC)' : '')
  const values = rows.flatMap((r) =>
    r
      .slice(1)
      .filter((v) => v !== null)
      .map(Number),
  )
  const min = Math.min(0, ...values),
    max = Math.max(0, ...values)
  const count = h > 240 ? 5 : 3
  const ys = scaleLinear()
    .domain([min, min === max ? 1 : max])
    .nice(count)
    .range([Math.max(31, h - 38), 17])
  const ticks = ys.ticks(count),
    numbers = tickLabels(ticks)
  const L = Math.min(w * 0.33, Math.max(...numbers.map((s) => s.length)) * 7 + 13),
    R = w - 27
  const xs = scaleLinear()
    .domain([0, n - 1])
    .range([L, R])
  const spacing = Math.max(46, Math.min(126, Math.max(...labels.map((x) => x.length)) * 7.5 + 14))
  const stride = Math.max(1, Math.ceil((spacing * (n - 1)) / Math.max(R - L, 1)))
  const active = (i: number) =>
    rows[selected][i] === null ? 'Missing' : formatValue(rows[selected][i], cols[i])
  const measure = (k: number) =>
    line<Row>()
      .defined((r) => r[k] !== null)
      .x((_, i) => xs(i))
      .y((r) => ys(Number(r[k])))(rows)
  const exportRows = () =>
    download(
      new Blob([csv(utc ? [{ ...cols[0], name: 'hour_utc' }, ...cols.slice(1)] : cols, rows)], {
        type: 'text/csv;charset=utf-8',
      }),
      filename(title) + '-comparison.csv',
    )
  const hint = rows.some((r) => r.includes(null))
  return (
    <Modal
      title={title}
      className="wide-modal contrast-modal"
      icon={Columns2}
      close={close}
      sub={
        <>
          {source?.name} · {int(source?.count ?? 0)} rows · By {groups[0].column}
        </>
      }
      foot={
        <>
          <button className="btn outline" onClick={exportRows}>
            <Download size={15} />
            Export CSV
          </button>
          <div className="push" />
          <button className="btn primary" onClick={close}>
            Back
          </button>
        </>
      }
    >
      <div className="contrast-tools">
        <span>
          <Check size={16} />
          Two full results
        </span>
        {peers.length > 1 && (
          <select
            aria-label="Compare with"
            value={pair.right.card.id}
            onChange={(ev) => choose(ev.target.value)}
          >
            {peers.map((p) => (
              <option key={p.right.card.id} value={p.right.card.id}>
                {p.right.number} · {filterText(p.groups[1])}
              </option>
            ))}
          </select>
        )}
        <div className="push" />
        <button className="text-btn" onClick={() => toggle(!table)}>
          {table ? (
            <>
              <ChartLine size={16} />
              View chart
            </>
          ) : (
            <>
              <Table2 size={16} />
              View table
            </>
          )}
        </button>
      </div>
      {pair.common.length > 0 && (
        <div className="contrast-common">{pair.common.map(filterText).join(' · ')}</div>
      )}
      <div className="contrast-metrics" aria-live="polite">
        <div className="cross-label">
          {table ? pretty(left.x.name) : labels[selected]}
          {!table && !!difference && <span title={difference}>{difference}</span>}
        </div>
        {[left, right].map((item, i) => (
          <div className="series" key={item.card.id} style={{ color: textFor(colors[i]) }}>
            <div>
              <i />
              <span className="ordinal">{item.number}</span>
              <b title={filterText(groups[i])}>{groups[i].value || "''"}</b>
            </div>
            {!table && <strong>{active(i + 1)}</strong>}
            {peaks[i].index !== -1 && <span className="series-peak">{peakLabel(i)}</span>}
          </div>
        ))}
      </div>
      {table ? (
        <div className="contrast-table">
          <Grid columns={cols} rows={rows} />
        </div>
      ) : (
        <div
          className="contrast-chart"
          ref={ref}
          role="slider"
          aria-label={'Comparison point · ' + left.x.name}
          tabIndex={0}
          aria-valuemin={0}
          aria-valuemax={n - 1}
          aria-valuenow={selected}
          aria-valuetext={
            labels[selected] + ' · ' + groups.map((g, i) => g.value + ' ' + active(i + 1)).join(', ')
          }
          onKeyDown={(e) => {
            if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return
            e.preventDefault()
            at(
              e.key === 'Home'
                ? 0
                : e.key === 'End'
                  ? n - 1
                  : Math.max(
                      0,
                      Math.min(n - 1, selected + (['ArrowRight', 'ArrowUp'].includes(e.key) ? 1 : -1)),
                    ),
            )
          }}
          onPointerMove={(e) =>
            at(Math.round(xs.clamp(true).invert(e.clientX - e.currentTarget.getBoundingClientRect().left)))
          }
          onPointerDown={(e) =>
            at(Math.round(xs.clamp(true).invert(e.clientX - e.currentTarget.getBoundingClientRect().left)))
          }
        >
          {w > 105 && h > 68 && (
            <svg aria-hidden="true" width={w} height={h}>
              {ticks.map((v, i) => (
                <g key={v}>
                  <line
                    x1={L}
                    x2={R}
                    y1={ys(v)}
                    y2={ys(v)}
                    stroke="#d7dfd9"
                    strokeDasharray={v === 0 ? '' : '3 3'}
                  />
                  <text x={L - 10} y={ys(v)} dy=".35em" textAnchor="end">
                    {numbers[i]}
                  </text>
                </g>
              ))}
              {labels.map((v, i) =>
                i % stride === 0 ? (
                  <text key={v} x={xs(i)} y={h - 13} textAnchor="middle">
                    {v.length > 14 ? v.slice(0, 13) + '…' : v}
                  </text>
                ) : null,
              )}
              <line
                x1={xs(selected)}
                x2={xs(selected)}
                y1="8"
                y2={h - 37}
                stroke="#52605a"
                strokeDasharray="3 4"
              />
              {[1, 2].map((k) => (
                <g key={k}>
                  <path
                    d={measure(k) ?? ''}
                    fill="none"
                    stroke={colors[k - 1]}
                    strokeWidth={2.5}
                    strokeDasharray={k === 2 ? '7 3' : undefined}
                    strokeLinejoin="round"
                  />
                  {rows.map((r, i) =>
                    r[k] !== null &&
                    (i === selected ||
                      n <= 48 ||
                      rows[i - 1]?.[k] === null ||
                      rows[i + 1]?.[k] === null ||
                      n === 1) ? (
                      <circle
                        key={i}
                        cx={xs(i)}
                        cy={ys(Number(r[k]))}
                        r={i === selected ? 5.3 : 3}
                        fill={colors[k - 1]}
                        stroke="white"
                        strokeWidth="1.25"
                      />
                    ) : null,
                  )}
                </g>
              ))}
            </svg>
          )}
        </div>
      )}
      <p className="hint contrast-caption">
        {hint ? 'A gap indicates a missing measurement. Zero values appear on the line. ' : ''}
        {!table && (
          <>
            <span className="desktop-tip">Move the pointer or use the arrow keys. </span>
            <span className="touch-tip">Tap or drag along the line. </span>
          </>
        )}
        {left.hourly ? 'Each hour includes all days in scope.' : 'The horizontal axis spaces values evenly.'}
      </p>
    </Modal>
  )
}
