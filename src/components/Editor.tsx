import { lazy, Suspense, useState, useRef, useLayoutEffect, type ReactNode } from 'react'
import {
  ChartColumn,
  ChevronDown,
  ChevronRight,
  CodeXml,
  Database,
  Filter,
  GitBranch,
  ListFilter,
  Play,
  Plus,
  Settings2,
  Trash2,
  MessageSquareText,
  X,
  Shuffle,
  Rows3,
  Check,
  ShieldCheck,
  ListChecks,
  LoaderCircle,
  TriangleAlert,
} from 'lucide-react'
import {
  filterOps,
  filterText,
  numeric,
  scalar,
  getResult,
  noValue,
  opNames,
  type Column,
  type Filter as Predicate,
  type Viz,
  type Settings,
  type Sampling,
} from '../model'
import {
  useApp,
  closeEditor,
  applyEditor,
  editDraft,
  editTab,
  findCard,
  inspectDraft,
  suggest,
  cancelCheck,
  type Editor,
} from '../workspace'
import { invalid } from '../lib/validation'
import { axes, maxPoints } from '../engine/sql'
import { propose, suggestions } from '../lib/prompt'
import { BreakdownPicker } from './BreakdownPicker'
import { int, ms } from '../lib/format'
import { palette, palettes } from './Plot'
import { IconBtn, Item, Pop } from './UI'
import { vizIcons, vizNames, statusOf } from './Cards'
const SqlInput = lazy(() => import('./SqlInput'))
const empty: Column[] = []
const tabs = [
  ['sql', 'Query', CodeXml],
  ['scope', 'Scope', ListFilter],
  ['view', 'View', ChartColumn],
] as const
function SectionHead({ children, icon: Icon }: { children: ReactNode; icon: typeof Filter }) {
  return (
    <h3 className="section-title">
      <Icon size={16} />
      {children}
    </h3>
  )
}
function CheckButton({ editor: e }: { editor: Editor }) {
  const ready = useApp((s) => s.ready)
  if (e.inspection?.state === 'loading')
    return (
      <button className="text-btn" onClick={cancelCheck}>
        <LoaderCircle className="spin" size={14} />
        Cancel check
      </button>
    )
  return (
    <button
      className="text-btn"
      disabled={!ready || !!invalid(e.draft)}
      onClick={() => {
        document.querySelector('.cm-editor')?.dispatchEvent(new CustomEvent('trama-dismiss'))
        void inspectDraft()
      }}
      title="Check syntax and output columns without running the full query"
    >
      <ListChecks size={15} />
      Check SQL
    </button>
  )
}
function CheckReport({ editor: e }: { editor: Editor }) {
  const check = e.inspection
  if (!check || check.state === 'loading') return null
  if (check.state === 'error')
    return (
      <div role="alert" className="check-report issue">
        <div className="row">
          <TriangleAlert size={14} />
          Check your SQL or filters
        </div>
        <p>{check.reason}</p>
      </div>
    )
  const cols = check.columns ?? []
  return (
    <div role="status" className="check-report">
      <div className="row">
        <Check size={14} />
        Valid SQL · {int(cols.length)} {cols.length === 1 ? 'column' : 'columns'}
      </div>
      <div className="checked-cols">
        {cols.slice(0, 10).map((c) => (
          <code key={c.name} title={c.name + ' · ' + c.type}>
            {c.name}
          </code>
        ))}
        {cols.length > 10 && <span>and {int(cols.length - 10)} more</span>}
      </div>
      {check.reason && e.draft.settings.sample.enabled && <p>{check.reason}</p>}
    </div>
  )
}
function SectionSql({ editor: e, cols }: { editor: Editor; cols: Column[] }) {
  const c = e.draft,
    source = useApp((s) => s.doc.source)
  const r = useApp((s) => s.runs[c.id])
  const suggestion = e.suggestion,
    set = suggest
  const q = useRef<HTMLTextAreaElement>(null)
  const [showQuestion, toggle] = useState(
    !!suggestion || (e.mode !== 'branch' && (e.mode !== 'edit' || !!c.question)),
  )
  const origin = useApp((s) => s.doc.links)
  const parents = origin.filter((l) => l.to === c.id)
  const offer = (text: string) => {
    set(propose(text, cols))
  }
  useLayoutEffect(() => {
    if (e.focusQuestion) q.current?.focus()
  }, [e.focusQuestion])
  return (
    <>
      <label className="control">
        <span>Card title</span>
        <input
          placeholder="Query name"
          maxLength={240}
          value={c.title}
          onFocus={(ev) => {
            if (c.title === 'New query') ev.target.select()
          }}
          onChange={(ev) => editDraft({ title: ev.target.value })}
        />
      </label>
      <div className="assistant-block">
        <div className="row label-line">
          <button
            className="field-label"
            onClick={() => {
              if (showQuestion) set(undefined)
              toggle(!showQuestion)
            }}
          >
            Question <small>Optional</small>
            {showQuestion ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
          {showQuestion && (
            <Pop
              label="Example questions"
              cls="text-btn"
              align="right"
              width={290}
              trigger={
                <>
                  Examples
                  <ChevronDown size={13} />
                </>
              }
            >
              {(close) => (
                <>
                  {suggestions(cols).map((t) => (
                    <Item
                      key={t}
                      onClick={() => {
                        editDraft({ question: t })
                        offer(t)
                        close()
                      }}
                    >
                      {t}
                    </Item>
                  ))}
                </>
              )}
            </Pop>
          )}
        </div>
        {showQuestion && (
          <>
            <div className="question-box">
              <textarea
                aria-label="Question"
                ref={q}
                placeholder={suggestions(cols)[1] ?? 'How many rows are there?'}
                maxLength={5000}
                value={c.question}
                onChange={(ev) => {
                  editDraft({ question: ev.target.value })
                  set(undefined)
                }}
              />
              <div className="assistant-line">
                <span title="Local rules use column names and types. No data leaves this device.">
                  <ShieldCheck size={13} />
                  Local rules
                </span>
                <button
                  className="text-btn"
                  disabled={!c.question.trim() || !cols.length}
                  onClick={() => offer(c.question)}
                >
                  <MessageSquareText size={14} />
                  Suggest SQL
                </button>
              </div>
            </div>
            {suggestion && (
              <div className="proposal">
                <div className="row">
                  <b>{suggestion.sql ? 'Review suggestion' : 'More detail needed'}</b>
                  <IconBtn icon={X} label="Discard suggestion" size={14} onClick={() => set(undefined)} />
                </div>
                {suggestion.sql && <pre>{suggestion.sql}</pre>}
                <p>{suggestion.explanation}</p>
                {suggestion.sql && <p>Use or discard this SQL suggestion before continuing.</p>}
                {suggestion.sql && (
                  <button
                    className="btn small primary"
                    onClick={() => {
                      editDraft({ sql: suggestion.sql! })
                      set(undefined)
                    }}
                  >
                    <Check size={14} />
                    Use this SQL
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
      <div>
        <div className="row label-line">
          <div className="row">
            <span className="field-label">{suggestion?.sql ? 'Current SQL' : 'SQL'}</span>
            <span className="source-label" title={source?.name}>
              <Database size={13} />
              data
            </span>
          </div>
          <CheckButton editor={e} />
        </div>
        <Suspense
          fallback={
            <div className="sql-box">
              <pre>{c.sql}</pre>
            </div>
          }
        >
          <SqlInput text={c.sql} columns={cols} change={(sql) => editDraft({ sql })} />
        </Suspense>
        <CheckReport editor={e} />
        <p className="hint">
          {source?.remote?.mode === 'ranges' && (
            <>
              Range reads · {int(c.settings.network ?? 256)} MiB per run. Select only the columns you
              need.{' '}
            </>
          )}
          Query the <code>data</code> view with SELECT or WITH. Use double quotes around column names.
        </p>
      </div>
      <button className="edit-summary" onClick={() => editTab('scope')}>
        <span className="row">
          <Filter size={15} />
          Scope and sampling
          <ChevronRight size={15} />
        </span>
        <span>
          {c.settings.filters.length ? c.settings.filters.map(filterText).join(' · ') : 'No input filters'}
          {c.settings.inputLimit ? ' · first ' + int(c.settings.inputLimit) + ' rows' : ''}
        </span>
        <span>
          {c.settings.sample.enabled
            ? 'Sample of ' +
              (c.settings.sample.unit === 'rows'
                ? int(c.settings.sample.size) + ' rows'
                : c.settings.sample.size + ' %') +
              ' and full query'
            : 'Full query only'}
        </span>
      </button>
      {parents.length > 0 && (
        <div className="provenance">
          <b>Derived from</b>
          {parents.map((l) => (
            <span key={l.id}>
              <GitBranch size={14} />
              {findCard(l.from)?.title}
              {l.filter ? ' · ' + filterText(l.filter) : ''}
            </span>
          ))}
          <small>The link records lineage. SQL and filters are independent.</small>
        </div>
      )}
      {r && (
        <div className="provenance">
          <b>
            {statusOf(r)} · version {r.version}
            {getResult(r) ? ' · ' + ms(getResult(r)!.ms) : ''}
          </b>
          <span>
            {source?.name} · {int(source?.count ?? 0)} rows
          </span>
          <small>Run {getResult(r)?.runId ?? r.runId}</small>
          {r.error && <p className="negative">{r.error}</p>}
        </div>
      )}
    </>
  )
}
function Numeric({
  label,
  value,
  change,
  min = 1,
  max = Number.MAX_SAFE_INTEGER,
  unit,
  decimal = false,
  disabled = false,
}: {
  label: string
  value: number
  change: (v: number) => void
  min?: number
  max?: number
  unit?: string
  decimal?: boolean
  disabled?: boolean
}) {
  return (
    <label className="control number-field">
      <span>{label}</span>
      <div className="number-input">
        <input
          aria-label={label}
          type="number"
          inputMode={decimal ? 'decimal' : 'numeric'}
          value={Number.isFinite(value) ? value : ''}
          disabled={disabled}
          min={min}
          max={max}
          step={decimal ? 'any' : 1}
          onChange={(e) => change(e.target.valueAsNumber)}
        />
        {unit && <small>{unit}</small>}
      </div>
    </label>
  )
}
function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      className="toggle"
      onClick={() => onChange(!checked)}
    >
      <i />
    </button>
  )
}
function SectionScope({ editor: e, cols }: { editor: Editor; cols: Column[] }) {
  const remote = useApp((s) => s.doc.source?.remote?.mode === 'ranges')
  const s = e.draft.settings,
    f = s.filters,
    sample = s.sample
  const change = (patch: Partial<Settings>) => editDraft({ settings: { ...s, ...patch } })
  const sampleChange = (patch: Partial<Sampling>) => change({ sample: { ...sample, ...patch } })
  const changeFilter = (i: number, patch: Partial<Predicate>) =>
    change({ filters: f.map((q, j) => (j === i ? { ...q, ...patch } : q)) })
  const add = () => {
    const col =
      cols.find((c) => c.type === 'VARCHAR' && !f.some((a) => a.column === c.name)) ??
      cols.find((c) => scalar(c.type)) ??
      cols[0]
    if (col)
      change({ filters: [...f, { column: col.name, op: scalar(col.type) ? '=' : 'is not null', value: '' }] })
  }
  return (
    <>
      <div className="settings-block">
        <SectionHead icon={Filter}>Input filters</SectionHead>
        <p className="hint">
          {!f.length
            ? 'The data view contains all source rows.'
            : 'All conditions apply before the SQL query runs.'}
        </p>
        {f.map((v, i) => {
          const type = cols.find((c) => c.name === v.column)?.type
          return (
            <div className="filter-row" key={i}>
              <select
                aria-label={'Filter column ' + (i + 1)}
                value={v.column}
                onChange={(ev) => {
                  const column = ev.target.value
                  changeFilter(i, {
                    column,
                    value: '',
                    op: scalar(cols.find((c) => c.name === column)?.type ?? '') ? '=' : 'is not null',
                  })
                }}
              >
                {!type && <option value={v.column}>{v.column} · missing</option>}
                {cols.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                aria-label={'Operator ' + (i + 1)}
                value={v.op}
                onChange={(ev) => changeFilter(i, { op: ev.target.value as Predicate['op'] })}
              >
                {filterOps
                  .filter((op) => noValue(op) || scalar(type ?? ''))
                  .map((o) => (
                    <option key={o} value={o}>
                      {opNames[o]}
                    </option>
                  ))}
              </select>
              <IconBtn
                icon={Trash2}
                label={'Remove filter ' + (i + 1)}
                size={16}
                onClick={() => change({ filters: f.filter((_, j) => j !== i) })}
              />
              {!noValue(v.op) && (
                <input
                  aria-label={'Value ' + (i + 1)}
                  placeholder={
                    type === 'BOOLEAN'
                      ? 'true or false'
                      : type?.startsWith('DATE')
                        ? 'YYYY-MM-DD'
                        : type === 'VARCHAR'
                          ? 'Exact text (blank = empty string)'
                          : 'Value · ' + type
                  }
                  value={v.value}
                  maxLength={8192}
                  onChange={(ev) => changeFilter(i, { value: ev.target.value })}
                />
              )}
            </div>
          )
        })}
        <button className="text-btn" disabled={f.length >= 32} onClick={add}>
          <Plus size={15} />
          Add filter
        </button>
        <label className="check-line">
          <input
            type="checkbox"
            checked={s.inputLimit !== null}
            onChange={(ev) => change({ inputLimit: ev.target.checked ? 50000 : null })}
          />
          Limit input rows
        </label>
        {s.inputLimit !== null && (
          <>
            <Numeric
              label="First rows after filtering"
              value={s.inputLimit}
              change={(inputLimit) => change({ inputLimit })}
            />
            <p className="hint warm">
              This changes the full result and its aggregates. The limit applies in file order before
              sampling.
            </p>
          </>
        )}
      </div>
      <div className="settings-block">
        <div className="row between">
          <SectionHead icon={Shuffle}>Sample result</SectionHead>
          <Switch
            checked={sample.enabled}
            label="Preview a sample"
            onChange={(enabled) =>
              sampleChange({
                enabled,
                ...(!enabled
                  ? {
                      seed:
                        Number.isInteger(sample.seed) && sample.seed >= 0 && sample.seed <= 2147483647
                          ? sample.seed
                          : 42,
                      size:
                        sample.unit === 'rows'
                          ? Number.isInteger(sample.size) && sample.size > 0 && sample.size <= 500000
                            ? sample.size
                            : 10000
                          : sample.size >= 0.001 && sample.size < 100
                            ? sample.size
                            : 10,
                    }
                  : {}),
              })
            }
          />
        </div>
        {sample.enabled ? (
          <>
            <div className="pair">
              <label className="control">
                <span>Unit</span>
                <select
                  aria-label="Sample unit"
                  value={sample.unit}
                  onChange={(ev) =>
                    sampleChange(
                      ev.target.value === 'rows'
                        ? { unit: 'rows', size: 10000 }
                        : { unit: 'percent', size: 10 },
                    )
                  }
                >
                  <option value="rows">Rows</option>
                  <option value="percent">Percentage</option>
                </select>
              </label>
              <Numeric
                label="Sample size"
                value={sample.size}
                min={sample.unit === 'percent' ? 0.001 : 1}
                max={sample.unit === 'percent' ? 99.999999 : 500000}
                unit={sample.unit === 'percent' ? '%' : undefined}
                decimal={sample.unit === 'percent'}
                change={(size) => sampleChange({ size })}
              />
            </div>
            <Numeric
              label="Seed"
              value={sample.seed}
              min={0}
              max={2147483647}
              change={(seed) => sampleChange({ seed })}
            />
            <p className="hint">
              {sample.unit === 'rows'
                ? 'Reservoir sampling selects up to the chosen number of rows.'
                : 'Bernoulli sampling selects each row with the chosen probability. The sample size varies.'}{' '}
              The full query runs next. Sample values are never extrapolated.
            </p>
          </>
        ) : (
          <p className="hint">Only the full query will run on this scope.</p>
        )}
      </div>
      <div className="settings-block">
        <SectionHead icon={Rows3}>Pagination and resources</SectionHead>
        <Numeric
          label="Rows per page"
          min={1}
          max={500}
          value={s.pageSize}
          change={(pageSize) => change({ pageSize })}
        />
        <p className="hint">From 1 to 500. Pagination preserves aggregates.</p>
        <div className="pair">
          <Numeric
            label="Time limit"
            value={s.seconds}
            min={1}
            max={600}
            unit="s"
            change={(seconds) => change({ seconds })}
          />
          <Numeric
            label="DuckDB memory"
            value={s.memory}
            min={32}
            max={2048}
            unit="MB"
            change={(memory) => change({ memory })}
          />
        </div>
        <p className="hint">
          Allow 1 to 600 seconds per run and 32 to 2,048 MB for DuckDB’s memory manager. The browser needs
          additional memory.
        </p>
        {remote && (
          <>
            <Numeric
              label="Remote read limit per run"
              value={s.network ?? 256}
              min={1}
              max={16384}
              unit="MiB"
              change={(network) => change({ network })}
            />
            <p className="hint">
              From 1 to 16,384 MiB. The query stops at the limit. Even a sample can scan the entire file.
            </p>
          </>
        )}
      </div>
    </>
  )
}
function SectionView({ editor: e, cols }: { editor: Editor; cols: Column[] }) {
  const c = e.draft,
    v = c.viz
  const r = useApp((s) => s.runs[c.id])
  const parent = useApp((s) => s.runs[e.parent ?? ''])
  const baseline = findCard(e.parent ?? c.id)
  const changed = baseline?.type === 'query' && baseline.sql !== c.sql
  const data = e.inspection?.columns ?? (changed ? undefined : getResult(r ?? parent)?.grid.columns)
  const columns = data ?? cols
  const a = axes(v, columns)
  const cap = maxPoints(v)
  const change = (patch: Partial<Viz>) => editDraft({ viz: { ...v, ...patch } })
  const names: Record<Viz['agg'], string> = {
    none: 'None',
    avg: 'Average',
    sum: 'Sum',
    count: 'Count non-null values',
    min: 'Minimum',
    max: 'Maximum',
  }
  const choose = (kind: Viz['kind']) =>
    change({
      kind,
      ...((kind === 'bar' && v.limit && v.limit > 60) ||
      (v.limit !== null && (!Number.isInteger(v.limit) || v.limit < 1 || v.limit > 500))
        ? { limit: null }
        : {}),
      ...(v.kind === 'table' && kind === 'line' ? { color: 'coral' } : {}),
    })
  return (
    <>
      <div className="view-selector">
        {(['table', 'bar', 'line'] as const).map((k) => {
          const Icon = vizIcons[k]
          return (
            <button key={k} className={v.kind === k ? 'active' : ''} onClick={() => choose(k)}>
              <Icon size={21} />
              {vizNames[k]}
            </button>
          )
        })}
      </div>
      {v.kind === 'table' ? (
        <div className="settings-block">
          <SectionHead icon={Rows3}>Paginated table</SectionHead>
          <p className="hint">
            All output columns are shown. Numbers use US formatting. Expand the table to see values as
            returned by the engine.
          </p>
          <Numeric
            label="Rows per page"
            value={c.settings.pageSize}
            max={500}
            change={(pageSize) => editDraft({ settings: { ...c.settings, pageSize } })}
          />
        </div>
      ) : (
        <>
          <div className="settings-block">
            <SectionHead icon={Settings2}>Chart data</SectionHead>
            <p className="hint">
              {e.inspection?.columns
                ? 'Verified columns for this SQL.'
                : data
                  ? 'Columns from the last result.'
                  : 'Showing source columns. Check SQL to select output aliases.'}{' '}
              Automatic mode picks compatible axes.
            </p>
            {!data && (
              <>
                <CheckButton editor={e} />
                <CheckReport editor={e} />
              </>
            )}
            <label className="control">
              <span>X-axis · category or date</span>
              <select aria-label="X-axis" value={v.x} onChange={(ev) => change({ x: ev.target.value })}>
                <option value="">Automatic{a.x && !v.x ? ' · ' + a.x : ''}</option>
                {v.x && !columns.some((k) => k.name === v.x) && <option value={v.x}>{v.x} · check</option>}
                {columns
                  .filter((k) => scalar(k.type))
                  .map((k) => (
                    <option value={k.name} key={k.name}>
                      {k.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="control">
              <span>Y-axis · measure</span>
              <select aria-label="Y-axis" value={v.y} onChange={(ev) => change({ y: ev.target.value })}>
                <option value="">Automatic{a.y && !v.y ? ' · ' + a.y : ''}</option>
                {v.y && !columns.some((k) => k.name === v.y && (numeric(k.type) || v.agg === 'count')) && (
                  <option value={v.y}>{v.y} · check</option>
                )}
                {columns
                  .filter((k) => numeric(k.type) || v.agg === 'count')
                  .map((k) => (
                    <option value={k.name} key={k.name}>
                      {k.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="control">
              <span>Aggregate Y by X</span>
              <select
                aria-label="Aggregation"
                value={v.agg}
                onChange={(ev) => change({ agg: ev.target.value as Viz['agg'] })}
              >
                {Object.entries(names).map(([id, t]) => (
                  <option value={id} key={id}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label className="control">
              <span>Chart order</span>
              <select
                aria-label="Chart order"
                value={v.order}
                onChange={(ev) => change({ order: ev.target.value as Viz['order'] })}
              >
                <option value="original">{v.agg === 'none' ? 'Query order' : 'X ascending'}</option>
                <option value="asc">X ascending</option>
                <option value="desc">X descending</option>
                <option value="value">Y descending</option>
              </select>
            </label>
            <label className="check-line">
              <input
                type="checkbox"
                checked={v.limit !== null}
                onChange={(ev) => change({ limit: ev.target.checked ? Math.min(cap, 20) : null })}
              />
              Limit chart points
            </label>
            {v.limit !== null && (
              <Numeric
                label="Visible limit"
                value={v.limit}
                max={cap}
                change={(limit) => change({ limit })}
              />
            )}
            <p className="hint">
              Up to {cap} points. Aggregation and limits apply to the entire SQL result for this view, across
              all pages.
            </p>
          </div>
          <div className="settings-block">
            <h3>Series color</h3>
            <div className="color-choice">
              {(Object.keys(palette) as Viz['color'][]).map((k) => (
                <button
                  key={k}
                  style={{ background: palette[k] }}
                  aria-label={palettes[k]}
                  title={palettes[k]}
                  onClick={() => change({ color: k })}
                >
                  {v.color === k && <Check size={17} />}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </>
  )
}
export function EditorPanel() {
  const editor = useApp((s) => s.editor),
    cols = useApp((s) => s.doc.source?.columns ?? empty)
  const ready = useApp((s) => s.ready)
  const scroll = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    scroll.current?.scrollTo(0, 0)
  }, [editor?.draft.id, editor?.tab])
  if (!editor) return null
  const error = invalid(editor.draft)
  const label = editor.mode === 'new' ? 'New query' : editor.mode === 'branch' ? 'New branch' : 'Edit query'
  return (
    <aside className="editor" aria-label={label} key={editor.draft.id}>
      <div className="editor-head">
        <h2>{label}</h2>
        <IconBtn icon={X} label="Close editor" onClick={() => closeEditor()} />
      </div>
      <nav className="editor-tabs">
        {tabs.map(([id, name, Icon]) => (
          <button key={id} className={editor.tab === id ? 'active' : ''} onClick={() => editTab(id)}>
            <Icon size={15} />
            {name}
          </button>
        ))}
      </nav>
      <div className="editor-scroll" ref={scroll}>
        {editor.parent && (
          <div className="branch-banner">
            <GitBranch size={16} />
            <div>
              <b>Derived from {findCard(editor.parent)?.title}</b>
              <span>
                {editor.draft.settings.filters.length
                  ? editor.draft.settings.filters.map(filterText).join(' · ')
                  : 'This query inherits the source scope.'}
              </span>
            </div>
          </div>
        )}
        {editor.parent && editor.tab === 'scope' && <BreakdownPicker editor={editor} cols={cols} />}
        {editor.tab === 'sql' ? (
          <SectionSql editor={editor} cols={cols} />
        ) : editor.tab === 'scope' ? (
          <SectionScope editor={editor} cols={cols} />
        ) : (
          <SectionView editor={editor} cols={cols} />
        )}
      </div>
      <div className="editor-foot">
        {editor.suggestion?.sql && editor.tab !== 'sql' && (
          <button className="text-btn" onClick={() => editTab('sql')}>
            Review pending suggestion
          </button>
        )}
        {(error || !ready) && (
          <p className="negative">{error ?? 'Reconnect the source to run this query.'}</p>
        )}
        <div className="row">
          <button className="btn outline" onClick={() => closeEditor()}>
            Close
          </button>
          {editor.dirty && (
            <button
              disabled={!!error || !!editor.suggestion?.sql}
              className="btn outline"
              title="Apply to canvas without running"
              onClick={() => applyEditor(false)}
            >
              Apply
            </button>
          )}
          <button
            className="btn primary"
            disabled={!ready || !!error || !!editor.suggestion?.sql}
            onClick={() => applyEditor()}
          >
            <Play size={15} />
            Run<kbd aria-hidden="true">Ctrl ↵</kbd>
          </button>
        </div>
      </div>
    </aside>
  )
}
