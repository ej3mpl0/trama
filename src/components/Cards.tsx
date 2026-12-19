import { memo, useRef, useLayoutEffect } from 'react'
import {
  ChartColumn,
  ChartLine,
  Table2,
  GitBranch,
  Ellipsis,
  CodeXml,
  Copy,
  Trash2,
  Split,
  Expand,
  RotateCw,
  Settings2,
  BookOpenText,
  ArrowUpRight,
  Download,
  Square,
  LoaderCircle,
  TriangleAlert,
  Filter,
  Check,
  Link2,
  Database,
  Play,
  Braces,
  PencilLine,
} from 'lucide-react'
import { type Node, type NodeProps, Handle, NodeResizer, Position } from '@xyflow/react'
import {
  type Card,
  type QueryCard,
  type NoteCard,
  type Run,
  type Result,
  type Viz,
  type Port,
  busy,
  getResult,
  filterText,
} from '../model'
import {
  useApp,
  changeViz,
  dialog,
  openEditor,
  duplicate,
  execute,
  derive,
  removeCard,
  changeNote,
  read,
  patchCard,
  newQuery,
  showSample,
  cancelRun,
  setTool,
  update,
} from '../workspace'
import { IconBtn, Pop, Item, Divider } from './UI'
import { Plot, palette, textFor } from './Plot'
import { CompareButton } from './Comparison'
import { Grid, Pager } from './Grid'
import { csv, filename, int, ms, bytes } from '../lib/format'
import { download } from '../lib/assets'
import { numberOf, casebook } from '../lib/analysis'
import { templates } from '../lib/examples'
import { queryCard } from '../model'
export type NodeData = { card: Card; ports: Port[]; chosen: boolean; linking: boolean; locked: boolean }
export type TramaNode = Node<NodeData, 'card'>
export const vizIcons = { table: Table2, bar: ChartColumn, line: ChartLine }
export const vizNames = { table: 'Table', bar: 'Bar', line: 'Line' }
export function ViewSwitch({
  kind,
  choose,
  disabled = false,
}: {
  kind: Viz['kind']
  choose: (v: Viz['kind']) => void
  disabled?: boolean
}) {
  return (
    <div className="switch nodrag" role="group" aria-label="Visualization type">
      {(['table', 'bar', 'line'] as const).map((k) => (
        <IconBtn
          key={k}
          label={vizNames[k]}
          icon={vizIcons[k]}
          active={kind === k}
          aria-pressed={kind === k}
          size={16}
          disabled={disabled}
          onClick={() => {
            if (k !== kind) choose(k)
          }}
        />
      ))}
    </div>
  )
}
export const statusOf = (r?: Run, waiting = false) => {
  if (r?.reference && busy(r) && !r.preview) return 'Example'
  if (!r) return waiting ? 'Queued' : 'Ready to run'
  if (r.phase === 'complete' && r.display === 'preview') return 'Sample'
  return {
    idle: 'Ready to run',
    queued: 'Queued',
    running: 'Running',
    preview: 'Sample',
    complete: 'Full',
    cancelled: 'Canceled',
    error: 'Error',
    stale: waiting ? 'Queued' : 'Out of date',
  }[r.phase]
}
export function downloadCSV(c: QueryCard, r: Result) {
  download(
    new Blob([csv(r.grid.columns, r.grid.rows)], { type: 'text/csv;charset=utf-8' }),
    filename(c.title) + (r.sampleCount === undefined ? '' : '-sample') + '-p' + (r.grid.page + 1) + '.csv',
  )
}
export function sampleText(c: QueryCard, r: Result) {
  const s = c.settings.sample
  return (
    (s.unit === 'rows' ? 'Reservoir' : 'Bernoulli · ' + s.size + ' %') +
    ' · ' +
    int(r.sampleCount ?? 0) +
    ' rows · seed ' +
    int(s.seed)
  )
}
export function ScopeSummary({ card: c, r }: { card: QueryCard; r?: Run }) {
  const result = getResult(r)
  const sample = result?.sampleCount !== undefined
  return (
    <div className="scope-copy">
      <strong>
        {result && result === r?.reference
          ? 'Example preview'
          : sample
            ? 'Sample result'
            : r?.final
              ? 'Full scope'
              : 'Input scope'}
      </strong>
      {result && result === r?.reference && (
        <p>This result ships with the example. DuckDB is running the query again on your device.</p>
      )}
      {sample && (
        <>
          <span>{sampleText(c, result!)}</span>
          <p>Raw sample counts. Groups and rankings may change when the full query finishes.</p>
        </>
      )}
      {c.settings.filters.map((f, i) => (
        <span key={i} className="filter-inline">
          <Filter size={12} />
          {filterText(f)}
        </span>
      ))}
      {c.settings.inputLimit ? (
        <span>Limited to {int(c.settings.inputLimit)} rows after filtering.</span>
      ) : c.settings.filters.length ? (
        <span>All rows matching the input filters.</span>
      ) : (
        <span>All rows, without input filters or a row limit.</span>
      )}
      <span>Table with {int(c.settings.pageSize)} rows per page.</span>
      {result?.received !== undefined && <span>Remote read · {bytes(result.received)} received</span>}
      {r?.stage && busy(r) && <span>{r.stage}</span>}
      {r?.final?.scopeCount !== undefined && (
        <span>Input rows in the full query · {int(r.final.scopeCount)}</span>
      )}
      {r?.final && (r.final.skip || r.final.blocked) && <span>{r.final.skip ?? r.final.blocked}</span>}
      {r?.error && <p className="negative">{r.error}</p>}
    </div>
  )
}
export function Status({ card: c, run: r }: { card: QueryCard; run?: Run }) {
  const loading = useApp((s) => s.starting)
  const result = getResult(r),
    sample = result?.sampleCount !== undefined,
    working = busy(r)
  const status = statusOf(r, loading)
  const cls =
    (working && !sample) || loading
      ? 'busy'
      : r?.phase === 'error'
        ? 'bad'
        : sample
          ? 'provisional'
          : r?.phase === 'complete'
            ? 'done'
            : 'idle'
  const canSample = !!r?.preview || (r?.final && !r.final.blocked)
  return (
    <Pop
      cls={'state-badge ' + cls}
      label={status + ' · View scope'}
      align="right"
      width={270}
      trigger={
        <>
          {cls === 'busy' ? (
            <LoaderCircle className="spin" size={13} />
          ) : cls === 'done' ? (
            <Check size={14} strokeWidth={2.25} />
          ) : (
            <i />
          )}
          {status}
        </>
      }
    >
      {(close) => (
        <>
          <ScopeSummary card={c} r={r} />
          <Divider />
          {r?.preview && !r.final && (
            <Item
              onClick={() => {
                showSample(c.id, false)
                close()
              }}
              disabled={working}
              icon={Database}
            >
              Run full query
            </Item>
          )}
          {r?.final && (
            <Item
              onClick={() => {
                showSample(c.id, false)
                close()
              }}
              active={!sample}
              disabled={working}
              icon={Database}
            >
              Full · {ms(r.final.ms)}
            </Item>
          )}
          {canSample && (
            <Item
              onClick={() => {
                showSample(c.id, true)
                close()
              }}
              active={sample}
              disabled={working}
              icon={Braces}
            >
              {r?.preview ? 'Sample · ' + ms(r.preview.ms) : 'Run sample'}
            </Item>
          )}
          <Item
            icon={Settings2}
            onClick={() => {
              openEditor(c.id, 'scope')
              close()
            }}
          >
            Scope and sampling
          </Item>
        </>
      )}
    </Pop>
  )
}
function Options({ card: c, run: r }: { card: Card; run?: Run }) {
  const ready = useApp((s) => s.ready)
  const result = getResult(r)
  const query = c.type === 'query'
  return (
    <Pop
      label={'Options for ' + c.title}
      cls="icon-btn more"
      trigger={<Ellipsis size={19} />}
      align="right"
      width={246}
    >
      {(close) => {
        const act = (fn: () => void) => () => {
          close()
          fn()
        }
        return (
          <>
            {query && (
              <>
                <Item icon={PencilLine} onClick={act(() => openEditor(c.id))}>
                  Edit query
                </Item>
                <Item icon={Expand} onClick={act(() => dialog({ kind: 'details', id: c.id }))}>
                  Expand result
                </Item>
                <Item icon={RotateCw} disabled={!ready || busy(r)} onClick={act(() => void execute(c.id))}>
                  Run again
                </Item>
                <Item icon={Settings2} onClick={act(() => openEditor(c.id, 'view'))}>
                  Chart settings
                </Item>
                <Item icon={Split} disabled={!ready} onClick={act(() => derive(c.id))}>
                  Branch with a filter
                </Item>
                <Divider />
              </>
            )}
            {c.type === 'note' && (
              <>
                <div className="note-colors" aria-label="Note color">
                  {(['yellow', 'lilac', 'mint', 'rose'] as const).map((t) => (
                    <button
                      type="button"
                      aria-label={{ yellow: 'Yellow', lilac: 'Lilac', mint: 'Mint', rose: 'Pink' }[t]}
                      key={t}
                      className={'note-dot ' + t}
                      onClick={act(() => changeNote(c.id, { tint: t }))}
                    >
                      {c.tint === t && <Check size={15} />}
                    </button>
                  ))}
                </div>
                <Divider />
              </>
            )}
            <Item icon={Copy} onClick={act(() => duplicate(c.id))} hint="Ctrl D">
              Duplicate
            </Item>
            <Item
              icon={Link2}
              onClick={act(() => {
                setTool('link')
                update({ linkFrom: c.id, selected: c.id })
              })}
            >
              Connect to another card
            </Item>
            {query && result && (
              <Item
                icon={Download}
                disabled={result.grid.partial}
                onClick={act(() => downloadCSV(c, result))}
              >
                Export page as CSV
              </Item>
            )}
            <Divider />
            <Item icon={Trash2} onClick={act(() => removeCard(c.id))} danger hint="Del">
              Delete
            </Item>
          </>
        )
      }}
    </Pop>
  )
}
export function CardBody({
  card: c,
  run: r,
  large = false,
  raw = false,
}: {
  card: QueryCard
  run?: Run
  large?: boolean
  raw?: boolean
}) {
  const result = getResult(r),
    ready = useApp((s) => s.ready),
    loading = useApp((s) => s.starting)
  if (!result) {
    if (busy(r) || loading)
      return (
        <div className="query-message">
          <LoaderCircle size={23} className="spin" />
          <span>{loading ? 'Starting DuckDB…' : (r?.stage ?? 'Queued…')}</span>
        </div>
      )
    const stale = r?.phase === 'stale' && !ready
    return (
      <div className={'query-message ' + (r?.phase === 'error' ? 'negative' : '')}>
        {r?.phase === 'error' ? (
          <TriangleAlert size={22} />
        ) : stale ? (
          <Database size={22} />
        ) : (
          <BookOpenText size={23} />
        )}
        <p className="nodrag nowheel">
          {stale
            ? 'Reconnect the file to refresh these results.'
            : (r?.error ?? (r?.phase === 'cancelled' ? 'Query canceled.' : 'This query has yet to run.'))}
        </p>
        {ready && (
          <div className="row">
            <button className="btn outline small nodrag" onClick={() => openEditor(c.id)}>
              <CodeXml size={15} />
              Edit SQL
            </button>
            <button className="btn primary small nodrag" onClick={() => void execute(c.id)}>
              <Play size={13} />
              Run
            </button>
          </div>
        )}
      </div>
    )
  }
  if (c.viz.kind === 'table')
    return (
      <Grid
        owner={!raw && !result.grid.partial && ready && result !== r?.reference ? c : undefined}
        rows={result.grid.rows}
        columns={result.grid.columns}
        compact={c.h < 308 && !large}
        preview={large}
        raw={raw}
        expanded={large}
        offset={c.settings.pageSize * result.grid.page}
      />
    )
  if (result.plot)
    return <Plot key={result.runId} card={c} plot={result.plot} columns={result.grid.columns} large={large} />
  return <div className="query-message">Set the chart axes.</div>
}
function Tags({ card: c, run: r }: { card: QueryCard; run?: Run }) {
  const result = getResult(r)
  const { filters, inputLimit } = c.settings
  const filter = filters[0]
  const sample = result?.sampleCount !== undefined
  if (!filter && !inputLimit && !sample && !result?.grid.partial && !result?.skip) return null
  return (
    <div className="tags nodrag">
      {filter && (
        <button
          className="filter-tag"
          style={
            c.viz.kind === 'line'
              ? { color: textFor(palette[c.viz.color]), backgroundColor: palette[c.viz.color] + '12' }
              : undefined
          }
          title={filters.map(filterText).join(' · ')}
          onClick={() => openEditor(c.id, 'scope')}
        >
          <Filter size={12} />
          <span>{filterText(filter)}</span>
          {filters.length > 1 ? ' +' + (filters.length - 1) : ''}
        </button>
      )}
      {!!inputLimit && (
        <button className="filter-tag" onClick={() => openEditor(c.id, 'scope')}>
          Input ≤ {int(inputLimit)}
        </button>
      )}
      {sample && (
        <button
          className="filter-tag warn"
          title={'Raw sample result · ' + sampleText(c, result!)}
          onClick={() => openEditor(c.id, 'scope')}
        >
          <span>
            {r?.phase === 'error' || r?.phase === 'cancelled' ? 'Sample · ' : ''}
            {sampleText(c, result!)}
          </span>
        </button>
      )}
      {result?.grid.partial && <span className="filter-tag warn">Text truncated</span>}
      {result?.skip && (
        <button className="filter-tag" title={result.skip} onClick={() => openEditor(c.id, 'scope')}>
          No preview
        </button>
      )}
    </div>
  )
}
function Ordinal({ id }: { id: string }) {
  const index = useApp((s) => s.doc.cards.findIndex((c) => c.id === id))
  return (
    <span aria-hidden="true" className="ordinal">
      {numberOf(index)}
    </span>
  )
}
export function Query({ card: c, inReader = false }: { card: QueryCard; inReader?: boolean }) {
  const r = useApp((s) => s.runs[c.id]),
    result = getResult(r)
  const working = busy(r)
  const icon = c.viz.kind
  const table = icon === 'table'
  const article = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    // When the result arrives, follow the focus only if the user is still waiting on this card.
    const element = article.current
    if (result && element && document.activeElement === element)
      element.querySelector<HTMLElement>('.plot-area, .grid-scroll')?.focus({ preventScroll: true })
  }, [result])
  return (
    <article
      ref={article}
      tabIndex={-1}
      data-result-id={c.id}
      className={'data-card kind-' + icon}
      aria-label={c.title}
      data-state={r?.phase}
    >
      <header className="card-head">
        <Ordinal id={c.id} />
        <h3 title={c.title + ' · Edit query'} onClick={inReader ? () => openEditor(c.id) : undefined}>
          {c.title}
        </h3>
        <Status card={c} run={r} />
        <div className="card-controls nodrag">
          <IconBtn
            icon={Expand}
            size={16}
            label={'Expand ' + c.title}
            onClick={() => dialog({ kind: 'details', id: c.id })}
          />
          <Options card={c} run={r} />
        </div>
      </header>
      <Tags card={c} run={r} />
      {r?.error && result && (
        <button
          className="inline-error nodrag"
          title={r.error}
          onClick={() => dialog({ kind: 'details', id: c.id })}
        >
          <TriangleAlert size={13} /> {r.error}
        </button>
      )}
      <div className="card-body">
        <CardBody card={c} run={r} />
      </div>
      <footer className="card-foot nodrag" onClick={(e) => e.stopPropagation()}>
        <button className="sql-btn" title="View question, SQL and scope" onClick={() => openEditor(c.id)}>
          <CodeXml size={16} />
          SQL
        </button>
        {r?.reference && result === r.reference ? (
          <span className="duration">Starting engine…</span>
        ) : working ? (
          <button className="stop-btn" onClick={() => cancelRun(c.id)}>
            <Square size={11} fill="currentColor" />
            Cancel
          </button>
        ) : (
          result &&
          (!table || c.w > 465) && (
            <span className="duration" title="Elapsed time reported by the engine">
              {ms(result.ms)}
            </span>
          )
        )}
        {table && result && !working && <Pager card={c} result={result} small />}
        <div className="right">
          {icon === 'line' && !!c.settings.filters.length && <CompareButton id={c.id} />}
          {!table && (
            <button
              type="button"
              className="branch-btn"
              aria-label="Branch with a filter"
              title="Branch with a filter"
              onClick={() => derive(c.id)}
            >
              <GitBranch size={15} />
              <span>Branch</span>
            </button>
          )}
          <ViewSwitch kind={icon} disabled={working} choose={(v) => changeViz(c.id, { kind: v })} />
        </div>
      </footer>
    </article>
  )
}
export function Note({ card: c }: { card: NoteCard }) {
  const key = useApp((s) => s.doc.source?.example)
  const ready = useApp((s) => s.ready)
  const hint =
    key && key !== 'requests' && c.text === templates[key].note.text && c.title === templates[key].note.title
      ? casebook[key]
      : undefined
  const checkpoint = useRef(true)
  const id = c.id
  useLayoutEffect(() => {
    // Focus once at mount. A delayed focus can steal the first keystroke
    // from somebody who has already moved to the note title.
    const current = read()
    const n = current.doc.cards.find((item) => item.id === id)
    if (current.selected === id && n?.type === 'note' && !n.text && n.title === 'Note')
      document.getElementById('note-' + id)?.focus({ preventScroll: true })
  }, [id])
  const change = (p: Partial<NoteCard>) => {
    changeNote(c.id, p, checkpoint.current)
    checkpoint.current = false
  }
  const blur = () => {
    checkpoint.current = true
  }
  return (
    <article
      tabIndex={-1}
      data-result-id={c.id}
      aria-label={'Note · ' + c.title}
      className={'note-card ' + c.tint}
    >
      <header className="note-head">
        <Ordinal id={c.id} />

        <input
          className="nodrag"
          aria-label="Note title"
          placeholder="Edit note title"
          value={c.title}
          maxLength={200}
          onChange={(e) => change({ title: e.target.value })}
          onBlur={blur}
          onKeyDown={(e) => {
            if (e.key === 'Enter') document.getElementById('note-' + c.id)?.focus()
          }}
        />
        <Options card={c} />
      </header>
      <textarea
        id={'note-' + c.id}
        className="nodrag nowheel nopan"
        aria-label="Note text"
        placeholder="Write a finding…"
        maxLength={20000}
        value={c.text}
        onChange={(e) => change({ text: e.target.value })}
        onBlur={blur}
      />
      {c.review ? (
        <Pop
          cls="note-action note-review"
          label="Review note"
          width={255}
          trigger={
            <>
              <TriangleAlert size={14} />
              Review note
            </>
          }
        >
          {(close) => (
            <>
              <div className="scope-copy">
                <strong>
                  {c.review === 'query'
                    ? 'The source query changed'
                    : c.review === 'source'
                      ? 'The source file changed'
                      : 'The source card was deleted'}
                </strong>
                <p>Check whether this finding still holds. Your note is unchanged.</p>
              </div>
              <Divider />
              <Item
                icon={Check}
                onClick={() => {
                  close()
                  changeNote(c.id, { review: undefined })
                }}
              >
                Mark as reviewed
              </Item>
            </>
          )}
        </Pop>
      ) : (
        hint && (
          <button
            className="note-action nodrag"
            disabled={!ready}
            onClick={() => newQuery({ ...queryCard(), ...hint })}
          >
            Review query <ArrowUpRight size={15} />
          </button>
        )
      )}
    </article>
  )
}
const positions = { left: Position.Left, top: Position.Top, right: Position.Right, bottom: Position.Bottom }
export const CardNode = memo(function CardNode({ data, selected }: NodeProps<TramaNode>) {
  const { card: c, ports, linking, chosen, locked } = data
  const note = c.type === 'note'
  return (
    <div
      className={
        'node-frame ' +
        (note ? 'paper ' : '') +
        (chosen || selected ? 'chosen ' : '') +
        (linking ? 'linking ' : '') +
        (locked ? 'locked' : '')
      }
      data-card-id={c.id}
    >
      {note ? <Note card={c} /> : <Query card={c} />}
      <NodeResizer
        isVisible={chosen && !locked}
        minWidth={note ? 240 : 366}
        minHeight={note ? 132 : 244}
        maxWidth={3200}
        maxHeight={2400}
        color="#254d94"
        handleClassName="card-corner"
        lineClassName="resize-line"
        onResizeEnd={(_, p) => patchCard(c.id, { x: p.x, y: p.y, w: p.width, h: p.height })}
      />
      {(Object.entries(positions) as [Port, Position][]).map(([p, pos]) => (
        <Handle
          key={p}
          position={pos}
          type="source"
          id={p}
          isConnectable={!locked || linking}
          className={ports.includes(p) ? 'occupied' : ''}
        />
      ))}
    </div>
  )
})
