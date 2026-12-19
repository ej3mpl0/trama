import { useLayoutEffect, useMemo, useState, useRef } from 'react'
import { ChevronLeft, ChevronRight, Table2, GitBranch } from 'lucide-react'
import { busy, numeric, type Column, type QueryCard, type Result, type Row } from '../model'
import { formatValue, pretty, int } from '../lib/format'
import { movePage, useApp, derive } from '../workspace'
import { cellFilter } from '../lib/analysis'
import { IconBtn, useBox } from './UI'
export function Grid({
  columns,
  rows,
  preview = false,
  raw = false,
  expanded = false,
  compact = false,
  offset = 0,
  owner,
}: {
  columns: Column[]
  rows: Row[]
  preview?: boolean
  raw?: boolean
  expanded?: boolean
  compact?: boolean
  offset?: number
  owner?: QueryCard
}) {
  const viewport = useRef<HTMLDivElement>(null)
  const { width, height } = useBox(viewport, !!rows.length)
  const [{ top, left }, scroll] = useState({ top: 0, left: 0 })
  useLayoutEffect(() => {
    if (viewport.current) {
      viewport.current.scrollTop = 0
      viewport.current.scrollLeft = 0
    }
    scroll({ top: 0, left: 0 })
  }, [rows, columns])
  const rowH = compact ? 31 : preview ? 37 : 34,
    head = compact ? 30 : preview ? 37 : 34
  const geometry = useMemo(() => {
    const sizes = columns.map((col, i) => {
      if (columns.length > 80) return 162
      const len = Math.max(
        col.name.length * (preview ? 7.68 : 7.05),
        ...rows
          .slice(0, 10)
          .map(
            (row) =>
              Math.min(100, (raw ? String(row[i] ?? 'NULL') : formatValue(row[i], col)).length) *
              (preview ? 7.65 : 7.4),
          ),
      )
      return Math.min(
        preview ? 238 : 210,
        Math.max(
          preview ? 112 : 76,
          Math.ceil(len) +
            (preview ? 33 : 25) +
            (preview ? 0 : Number(i === 0 || i === columns.length - 1) * 7),
        ),
      )
    })
    const base = sizes.reduce((a, b) => a + b, 0)
    const gutter = preview ? 55 : 0
    const slack = Math.max(0, (width - base - gutter) / columns.length)
    let x = gutter
    const cells = sizes.map((size, i) => {
      const start = x
      x += size + slack
      return { i, start, width: size + slack }
    })
    return { cells, total: Math.round(x) }
  }, [columns, width, preview, rows, raw])
  const visible = geometry.cells.filter(
    (c) => c.start + c.width >= left - 150 && c.start <= left + width + 150,
  )
  const from = Math.max(0, Math.floor((top - head) / rowH) - 4)
  const to = Math.min(rows.length, Math.ceil((top + height) / rowH) + 5)
  const isNum = (i: number) => numeric(columns[i].type)
  const colTitle = (i: number) => (raw ? columns[i].name : pretty(columns[i].name))
  if (!rows.length)
    return (
      <div className="query-message">
        <Table2 size={22} />
        <strong>No rows</strong>
        <p>This query returned no rows in the current scope.</p>
      </div>
    )
  return (
    <div
      ref={viewport}
      role="table"
      aria-label={preview && !expanded ? 'Data preview' : 'SQL result'}
      aria-rowcount={rows.length + 1}
      aria-colcount={columns.length + (preview ? 1 : 0)}
      className={
        'grid-scroll nodrag nowheel nopan ' +
        (preview ? 'preview-grid' : '') +
        (compact ? ' compact' : '') +
        (expanded && !raw ? ' formatted' : '')
      }
      tabIndex={0}
      onScroll={(e) => scroll({ top: e.currentTarget.scrollTop, left: e.currentTarget.scrollLeft })}
    >
      <div className="grid-space" style={{ width: geometry.total, height: rows.length * rowH + head }}>
        <div className="grid-row grid-head" role="row" style={{ height: head }}>
          {preview && (
            <div className="grid-cell row-number" role="columnheader">
              #
            </div>
          )}
          {visible.map(({ i, start, width }) => (
            <div
              key={i}
              className={'grid-cell ' + (isNum(i) ? 'num' : '')}
              style={{ width, left: start }}
              role="columnheader"
              aria-colindex={i + 1 + Number(preview)}
              title={columns[i].name + ' · ' + columns[i].type}
            >
              {colTitle(i)}
            </div>
          ))}
        </div>
        {rows.slice(from, to).map((row, r) => {
          const index = from + r
          return (
            <div
              key={index}
              className="grid-row"
              role="row"
              aria-rowindex={index + 2}
              style={{ height: rowH, top: head + index * rowH }}
            >
              {preview && (
                <div className="grid-cell row-number" role="cell">
                  {int(index + 1 + offset)}
                </div>
              )}
              {visible.map(({ i, start, width }) => {
                const val = row[i],
                  display = raw ? val : formatValue(val, columns[i])
                const filter = owner && cellFilter(columns[i], val, false, owner.settings.filters.length)
                const rendered =
                  val === null ? (
                    <span className="null-cell">NULL</span>
                  ) : val === '' ? (
                    <span className="blank-cell">''</span>
                  ) : (
                    display
                  )
                return (
                  <div
                    key={i}
                    style={{ width, left: start }}
                    role="cell"
                    aria-colindex={i + 1 + Number(preview)}
                    className={'grid-cell ' + (isNum(i) ? 'num ' : '')}
                    title={val === null ? 'Null' : val === '' ? 'Empty text' : val}
                  >
                    {owner && filter ? (
                      <button
                        className="filter-cell"
                        type="button"
                        aria-label={
                          'Filter by ' +
                          filter.column +
                          ' · ' +
                          (val === null ? 'NULL' : val === '' ? "'' · empty text" : display)
                        }
                        title={'Branch with filter · ' + (val ?? 'NULL')}
                        onClick={(ev) => {
                          ev.stopPropagation()
                          derive(owner.id, filter)
                        }}
                      >
                        <span>{rendered}</span>
                        <GitBranch size={13} />
                      </button>
                    ) : (
                      rendered
                    )}
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>
    </div>
  )
}
export function Pager({ card, result, small = false }: { card: QueryCard; result: Result; small?: boolean }) {
  const r = useApp((s) => s.runs[card.id])
  const { page, rows, more } = result.grid
  const start = page * card.settings.pageSize + 1,
    end = start + rows.length - 1
  const show = page > 0 || more
  const count = result.outputCount
  return (
    <div className="pager nodrag">
      {show && (
        <IconBtn
          icon={ChevronLeft}
          size={15}
          label="Previous page"
          disabled={!page || busy(r)}
          onClick={() => movePage(card.id, page - 1)}
        />
      )}
      <span title={'Page ' + int(page + 1)}>
        {rows.length ? int(start) + '–' + int(end) : '0'}
        {count !== undefined && (!small || show) ? ' of ' + int(count) : ''}
        {!show && small ? ' rows' : ''}
      </span>
      {show && (
        <IconBtn
          icon={ChevronRight}
          size={15}
          label="Next page"
          disabled={!more || busy(r)}
          onClick={() => movePage(card.id, page + 1)}
        />
      )}
      {!small && count === undefined && (
        <button className="text-btn" disabled={busy(r)} onClick={() => movePage(card.id, page, true)}>
          Count rows
        </button>
      )}
    </div>
  )
}
