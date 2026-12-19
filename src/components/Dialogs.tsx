import { useEffect, useMemo, useState } from 'react'
import {
  BookOpenText,
  ArrowRight,
  Check,
  ChevronRight,
  CircleHelp,
  Clock3,
  CodeXml,
  Database,
  Download,
  FileJson,
  FolderClock,
  FolderOpen,
  Layers3,
  Link2,
  LoaderCircle,
  Pencil,
  Play,
  RefreshCw,
  ScanEye,
  Square,
  Trash2,
  TriangleAlert,
  Unlink,
  FileText,
} from 'lucide-react'
import {
  examples,
  type Example,
  type Profile,
  type Source,
  type Project,
  type QueryCard,
  queryCard,
  type Run,
  busy,
  getResult,
  filterText,
} from '../model'
import {
  read,
  useApp,
  dialog,
  dismissDialog,
  confirmAction,
  calculateNulls,
  cancelStats,
  cancelHash,
  calculateHash,
  chooseParquet,
  reconnectSource,
  copySourceLink,
  shareUrl,
  chooseExample,
  rename,
  load,
  openEditor,
  execute,
  changeViz,
  unlink,
  goTo,
  pickProject,
  newQuery,
  beforeSwitch,
  cancelRun,
  showSample,
  errorDialog,
  flush,
} from '../workspace'
import { bytes, int, ms } from '../lib/format'
import { localProjects, deleteLocal } from '../lib/storage'
import { download, offlineDownload, exampleFile, portable, downloadLicenses } from '../lib/assets'
import { catalogue } from '../lib/examples'
import { exampleSeries } from '../lib/reference'
import { previewSQL } from '../lib/firstTable'
import { UrlDialog } from './UrlDialog'
import { Modal, IconBtn } from './UI'
import { TypeIcon } from './Chrome'
import { Status, ScopeSummary, ViewSwitch, CardBody, downloadCSV, sampleText } from './Cards'
import { Comparison } from './Comparison'
import { Grid, Pager } from './Grid'

const close = () => dialog()
function SchemaTable({ profile: p }: { profile: Profile }) {
  const busy = useApp((s) => s.stats),
    error = useApp((s) => s.statsError),
    cost = useApp((s) => s.statsMs)
  const [term, set] = useState('')
  const [max, limit] = useState(100)
  const list = p.columns
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => (c.name + ' ' + c.type).toLowerCase().includes(term.toLowerCase()))
  return (
    <div className="schema-wrap">
      <div className="schema-tools">
        <input
          type="search"
          aria-label="Filter schema"
          value={term}
          onChange={(e) => {
            set(e.target.value)
            limit(100)
          }}
          placeholder="Search schema"
        />
        {p.fullNulls ? (
          <span className="positive">
            <Check size={15} />
            {p.received !== undefined && cost === undefined ? (
              'Nulls from metadata'
            ) : (
              <>Full null counts · {ms(cost ?? p.elapsed)}</>
            )}
          </span>
        ) : busy ? (
          <>
            <span className="hint">
              <LoaderCircle className="spin" size={14} />
              {busy}
            </span>
            <button className="btn outline small" onClick={cancelStats}>
              Cancel
            </button>
          </>
        ) : (
          <button className="btn small outline" onClick={() => void calculateNulls()}>
            <Play size={13} />
            Count all nulls
          </button>
        )}
      </div>
      {error && <p className="hint negative">{error}</p>}
      <div className="schema-scroll">
        <table className="schema">
          <thead>
            <tr>
              <th>Column</th>
              <th>DuckDB type</th>
              <th>Nulls in {int(p.rows.length)} rows</th>
              <th>Nulls in {int(p.count)} rows</th>
            </tr>
          </thead>
          <tbody>
            {list.slice(0, max).map(({ c, i }) => (
              <tr key={i}>
                <td>
                  <span>
                    <TypeIcon column={c} />
                    {c.name}
                  </span>
                </td>
                <td>
                  <code>{c.type}</code>
                </td>
                <td data-label={'Nulls in ' + int(p.rows.length) + ' rows'}>
                  {p.nulls[i] === undefined ? <small>Unread</small> : int(p.nulls[i]!)}
                </td>
                <td data-label={'Nulls in ' + int(p.count) + ' rows'}>
                  {p.fullNulls ? int(p.fullNulls[i]) : <small>Unknown</small>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.length > max && (
          <button className="btn outline small" onClick={() => limit(max + 100)}>
            Show more
          </button>
        )}
        {!list.length && <p className="muted-para">No columns found.</p>}
      </div>
    </div>
  )
}
function Fingerprint({ source: s, profile: p }: { source: Source; profile: Profile }) {
  const progress = useApp((st) => st.hashProgress)
  return (
    <div className="file-detail">
      <dl>
        <dt>Reference</dt>
        <dd>{s.path}</dd>
        <dt>Source</dt>
        <dd>
          {s.remote
            ? s.remote.mode === 'ranges'
              ? 'URL · range reads'
              : 'URL · in memory'
            : s.example
              ? 'Built-in synthetic example'
              : s.fileKey
                ? 'Local file with read permission'
                : 'Selected local file'}
        </dd>
        <dt>Size</dt>
        <dd>
          {bytes(s.size)} · {int(s.size)} bytes
        </dd>
        <dt>Last modified</dt>
        <dd>{s.lastModified || !s.remote ? new Date(s.lastModified).toLocaleString('en-US') : 'Unknown'}</dd>
        {s.remote && (
          <>
            <dt>Initial read</dt>
            <dd>
              {bytes(p.received ?? s.size)} · {int(p.received ?? s.size)} bytes
            </dd>
          </>
        )}
        <dt>Engine</dt>
        <dd>
          DuckDB {p.engine} · inspected in {ms(p.elapsed)}
        </dd>
        <dt>Quick fingerprint</dt>
        <dd>
          <code>{s.signature}</code>
          <p>SHA-256 of up to 192 KiB from the beginning, middle and end.</p>
        </dd>
        <dt>Full SHA-256</dt>
        <dd>
          {s.remote?.mode === 'ranges' ? (
            'Available when you open a local file.'
          ) : s.sha256 ? (
            <code>{s.sha256}</code>
          ) : progress !== undefined ? (
            <div className="row">
              <LoaderCircle className="spin" size={14} />
              {bytes(progress)} of {bytes(s.size)}
              <button className="text-btn" onClick={cancelHash}>
                Cancel
              </button>
            </div>
          ) : (
            <>
              <button className="btn outline small" onClick={() => void calculateHash()}>
                Compute full hash
              </button>
              <p>Reads the whole file now and each time you verify the project.</p>
            </>
          )}
        </dd>
      </dl>
      <p className="hint">
        {s.remote
          ? 'The project keeps the host and file name. The full URL stays out of the JSON.'
          : 'Your browser hides the absolute path. Trama saves the file reference and, where supported, stores read permission separately from the JSON.'}
      </p>
      {s.remote && shareUrl() && (
        <button className="text-btn" onClick={() => void copySourceLink()}>
          <Link2 size={15} />
          Copy Trama link
        </button>
      )}
    </div>
  )
}
function mobileHits() {
  const card = queryCard()
  card.title = 'Traffic by device'
  card.question = 'How many hits came from mobile devices?'
  card.sql = `SELECT CASE "IsMobile"
         WHEN 1 THEN 'Mobile'
         WHEN 0 THEN 'Non-mobile'
         ELSE 'Unknown'
       END AS device,
       COUNT(*) AS hits
FROM data
GROUP BY 1
ORDER BY hits DESC`
  card.viz = { ...card.viz, kind: 'bar', x: 'device', y: 'hits', color: 'teal' }
  card.w = 522
  card.h = 354
  newQuery(card)
}
function Preview({ source, profile: p }: { source: Source; profile: Profile }) {
  const statsMs = useApp((s) => s.statsMs)
  const [tab, set] = useState(p.projection?.length === 0 ? 1 : 0)
  const captions = ['First rows', 'Schema and nulls', 'File']
  const sql = previewSQL(p)
  // Link only to a currently unfiltered table with the same direct projection.
  // Never claim that an aggregate or a saved filtered card produced these rows.
  const table = useApp((s) =>
    s.ready
      ? s.doc.cards.find(
          (c): c is QueryCard =>
            c.type === 'query' &&
            c.sql.trim() === sql &&
            c.viz.kind === 'table' &&
            !c.pending &&
            !c.settings.filters.length &&
            c.settings.inputLimit === null,
        )
      : undefined,
  )
  const owner = table && !p.partial ? table : undefined
  const cols = useMemo(
    () => (p.projection ?? p.columns).map((c) => ({ ...c, origin: c.name })),
    [p.columns, p.projection],
  )
  return (
    <Modal
      className="wide-modal preview-modal"
      title={source.name}
      icon={Database}
      close={close}
      sub={
        int(source.count) +
        ' rows · ' +
        int(source.columns.length) +
        ' columns · ' +
        bytes(source.size) +
        (source.example ? ' · Synthetic example' : source.remote ? ' · ' + source.remote.host : '')
      }
      foot={
        <>
          <button className="btn outline" onClick={reconnectSource}>
            <RefreshCw size={15} />
            Reconnect
          </button>
          <div className="push" />
          {source.remote?.hits && p.columns.some((c) => c.name === 'IsMobile') && (
            <button className="btn outline hits-query" onClick={mobileHits}>
              <CodeXml size={16} />
              Example SQL
            </button>
          )}
          <button
            className="btn outline"
            onClick={() => {
              close()
              if (table) goTo(table.id)
            }}
          >
            {table ? 'Go to table' : 'Close'}
          </button>
          <button
            className="btn primary"
            onClick={() => {
              close()
              newQuery()
            }}
          >
            <CodeXml size={16} />
            New query
          </button>
        </>
      }
    >
      <nav className="modal-tabs">
        {captions.map((c, i) => (
          <button key={c} className={i === tab ? 'active' : ''} onClick={() => set(i)}>
            {c}
          </button>
        ))}
      </nav>
      <div className="preview-content">
        {source.remote && tab === 0 && (
          <div className="remote-reading">
            <span>
              <Link2 size={15} />
              {p.received !== undefined ? 'Range reads' : 'File in memory'}
            </span>
            <span>
              {bytes(p.received ?? source.size)} received
              {p.projection && (
                <>
                  {' '}
                  · {p.projection.length} of {p.columns.length} columns
                </>
              )}
            </span>
            {shareUrl() && (
              <button className="text-btn" onClick={() => void copySourceLink()}>
                Copy Trama link
              </button>
            )}
          </div>
        )}
        {p.warnings.map((w) => (
          <span className="hint warm" key={w}>
            {w}
          </span>
        ))}
        {tab === 0 && p.projection?.length === 0 && (
          <p className="hint">
            This file has large row groups. Trama loaded the row count and schema. Choose columns in “New
            query” to inspect values.
          </p>
        )}
        {tab === 0 && p.projection?.length !== 0 && (
          <>
            <div className="preview-grid-frame">
              <Grid preview raw columns={cols} rows={p.rows} owner={owner} />
            </div>
            <p className="hint">
              {p.rows.length
                ? 'First ' + int(p.rows.length) + ' unfiltered rows.'
                : 'This file has a valid schema and zero rows.'}{' '}
              Null values appear as <code>NULL</code>.
              {owner &&
                !!p.rows.length &&
                (source.example === 'requests' ? (
                  <span>
                    {' '}
                    To investigate errors, click the first <strong>503</strong> and choose “Another column”,
                    then “service”.
                  </span>
                ) : (
                  <span> Click a supported cell to branch on its value.</span>
                ))}
            </p>
          </>
        )}
        {tab === 1 && (
          <>
            <SchemaTable profile={p} />
            <p className="hint">
              {p.received !== undefined && p.fullNulls && statsMs === undefined
                ? 'Full counts come from statistics across all row groups. “Unread” marks a column outside the preview.'
                : 'Observed nulls cover only the preview. Counting all nulls reads every column.'}
            </p>
          </>
        )}
        {tab === 2 && <Fingerprint source={source} profile={p} />}
      </div>
    </Modal>
  )
}
const chartNames = {
  taxis_nyc: 'Midtown pickups by hour',
  sales: 'Monthly technology sales',
  sensors: 'Average temperature in the East by hour (UTC)',
  requests: 'Billing 503s by hour (UTC)',
}
function ExampleChart({ example }: { example: Example }) {
  const values = exampleSeries(example)
  const bars = example === 'sales' || example === 'requests'
  const high = Math.max(...values)
  const low = bars ? 0 : Math.min(...values)
  const x = (i: number) => 4 + (86 * i) / (values.length - 1)
  const y = (v: number) => 37 - ((v - low) / (high - low || 1)) * 30
  const gap = 90 / values.length
  const top = values.indexOf(high)
  return (
    <span className="example-icon" title={chartNames[example]} aria-hidden="true">
      <svg viewBox="0 0 94 42">
        <line x1="1" x2="93" y1="38" y2="38" stroke="#cbd5cf" />
        {bars ? (
          values.map((v, i) => (
            <rect
              x={2 + i * gap}
              y={Math.min(36, y(v))}
              width={gap * 0.76}
              height={Math.max(1, 37 - y(v))}
              fill={v === high ? 'var(--rust)' : 'currentColor'}
              key={i}
            />
          ))
        ) : (
          <>
            <polyline
              points={values.map((v, i) => x(i) + ',' + y(v)).join(' ')}
              fill="none"
              stroke="currentColor"
              strokeLinejoin="round"
              strokeWidth="2"
            />
            <circle cx={x(top)} cy={y(high)} r="3" fill="var(--rust)" stroke="white" />
          </>
        )}
      </svg>
    </span>
  )
}
function Examples() {
  return (
    <Modal
      title="Examples"
      className="examples-modal"
      sub="Choose a question to open a project with synthetic data."
      icon={Layers3}
      close={close}
      foot={
        <>
          <button className="btn outline" onClick={close}>
            Close
          </button>
          <button className="btn primary" onClick={() => void chooseParquet()}>
            <FolderOpen size={16} />
            Open Parquet
          </button>
        </>
      }
    >
      <div className="examples-list">
        {examples.map((k) => {
          const info = catalogue[k]
          return (
            <div className={'example ' + k} key={k}>
              <button className="example-title" onClick={() => chooseExample(k)}>
                <ExampleChart example={k} />
                <span>
                  <b>{info.name}</b>
                  <span>{info.description}</span>
                  <small>
                    {int(info.count)} rows · {info.fields} columns
                  </small>
                </span>
                <ChevronRight size={17} />
              </button>
              <IconBtn
                label={'Download ' + k + '.parquet'}
                icon={Download}
                onClick={() =>
                  void exampleFile(k)
                    .then((f) => download(f, f.name))
                    .catch(errorDialog)
                }
              />
            </div>
          )
        })}
      </div>
      <p className="hint">Find your previous work in “Local projects” in the project menu.</p>
    </Modal>
  )
}
function Projects() {
  const [projects, set] = useState<Project[]>()
  const [error, fail] = useState(false)
  const id = useApp((s) => s.doc.id)
  useEffect(() => {
    void flush()
      .then(localProjects)
      .then(set)
      .catch(() => fail(true))
  }, [])
  return (
    <Modal
      title="Local projects"
      icon={FolderClock}
      close={close}
      className="projects-modal"
      sub="Saved automatically in this browser."
      foot={
        <>
          <button className="btn outline" onClick={close}>
            Close
          </button>
          <button className="btn primary" onClick={() => void pickProject()}>
            <FileJson size={16} />
            Open project JSON
          </button>
        </>
      }
    >
      {error ? (
        <p className="negative">Local storage is unavailable. You can still open a JSON copy.</p>
      ) : !projects ? (
        <p className="hint">Loading projects…</p>
      ) : !projects.length ? (
        <p>No saved projects yet.</p>
      ) : (
        <div className="project-list">
          {projects.map((p) => (
            <div className={'project-list-row ' + (id === p.id ? 'current' : '')} key={p.id}>
              <button
                onClick={() => {
                  if (id === p.id) close()
                  else beforeSwitch(() => void load(p))
                }}
              >
                <span className="tile">
                  <FileText size={18} />
                </span>
                <span>
                  <b>
                    {p.name || 'Untitled'}
                    {p.id === id && <small>Current</small>}
                  </b>
                  <span>
                    {p.source?.name ?? 'No source'} · {p.cards.length} cards
                  </span>
                  <small>{new Date(p.updated).toLocaleString('en-US')}</small>
                </span>
              </button>
              {p.id !== id && (
                <IconBtn
                  icon={Trash2}
                  label={'Delete project ' + p.name}
                  onClick={() =>
                    confirmAction(
                      'Delete saved project',
                      'This will remove “' +
                        p.name +
                        '” from this browser. Your Parquet file and JSON copies will be kept.',
                      'Delete',
                      () =>
                        void deleteLocal(p.id)
                          .then(() => dialog({ kind: 'projects' }))
                          .catch(errorDialog),
                      true,
                    )
                  }
                />
              )}
            </div>
          ))}
        </div>
      )}
      <p className="hint">
        Save a JSON copy before clearing your browser data or switching devices. Keep the Parquet file
        separately.
      </p>
    </Modal>
  )
}
function Rename() {
  const [s, set] = useState(read().doc.name)
  return (
    <Modal
      title="Project name"
      icon={Pencil}
      close={close}
      foot={
        <>
          <button className="btn outline" onClick={close}>
            Cancel
          </button>
          <button className="btn primary" disabled={!s.trim()} onClick={() => rename(s)}>
            Save name
          </button>
        </>
      }
    >
      <label className="control">
        <span>Name</span>
        <input
          data-autofocus
          value={s}
          maxLength={168}
          onChange={(e) => set(e.target.value)}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') rename(s)
          }}
        />
      </label>
    </Modal>
  )
}
function Links() {
  const links = useApp((s) => s.doc.links),
    cards = useApp((s) => s.doc.cards)
  return (
    <Modal
      title="Connections"
      icon={Link2}
      close={close}
      sub="Arrows show how cards are related. Each query keeps its own scope and filters."
    >
      {links.map((l) => (
        <div className="link-list-row" key={l.id}>
          <button
            onClick={() => {
              close()
              goTo(l.from)
            }}
          >
            {cards.find((c) => c.id === l.from)?.title}
          </button>
          <ArrowRight size={15} />
          <button
            onClick={() => {
              close()
              goTo(l.to)
            }}
          >
            {cards.find((c) => c.id === l.to)?.title}
            {l.filter && <small>{filterText(l.filter)}</small>}
          </button>
          <IconBtn icon={Unlink} label="Remove link" onClick={() => unlink(l.id)} />
        </div>
      ))}
      {!links.length && (
        <p className="muted-para">
          Choose the connect tool and select two cards, or drag between connection points.
        </p>
      )}
    </Modal>
  )
}
function ResultDialog({ card: c, r }: { card: QueryCard; r?: Run }) {
  const [details, set] = useState(false)
  const [raw, setRaw] = useState(false)
  const ready = useApp((s) => s.ready)
  const source = useApp((s) => s.doc.source)
  const links = useApp((s) => s.doc.links)
  const all = useApp((s) => s.doc.cards)
  const current = getResult(r)
  const sample = current?.sampleCount !== undefined
  const smallTable =
    c.viz.kind === 'table' &&
    !details &&
    !!current &&
    current.grid.columns.length <= 5 &&
    [r?.preview, r?.final].every((v) => !v || (!v.grid.page && !v.grid.more && v.grid.rows.length <= 8))
  return (
    <Modal
      className={'wide-modal result-modal' + (smallTable ? ' small-table' : '')}
      title={c.title}
      sub={c.question || source?.name}
      close={close}
      icon={ScanEye}
      foot={
        <>
          <button
            className="btn outline"
            onClick={() => {
              close()
              openEditor(c.id)
            }}
          >
            <CodeXml size={16} />
            Edit SQL
          </button>
          {current && !details && c.viz.kind === 'table' && <Pager card={c} result={current} />}
          <div className="push" />
          {!details && current && (
            <button
              className="btn outline"
              disabled={current.grid.partial}
              onClick={() => downloadCSV(c, current)}
            >
              <Download size={15} />
              Page CSV
            </button>
          )}
          {busy(r) ? (
            <button className="btn outline" onClick={() => cancelRun(c.id)}>
              <Square size={13} />
              Cancel
            </button>
          ) : (
            <button className="btn primary" disabled={!ready} onClick={() => void execute(c.id)}>
              <Play size={14} />
              Run
            </button>
          )}
        </>
      }
    >
      <div className="result-tools">
        <Status card={c} run={r} />
        {current && (
          <span className="duration">
            <Clock3 size={13} />
            {ms(current.ms)}
          </span>
        )}
        {r?.preview && !r.final && !busy(r) && (
          <button className="text-btn" onClick={() => showSample(c.id, false)}>
            Run full query
          </button>
        )}
        {r?.final && (
          <div className="compare">
            <button
              className={!sample ? 'active' : ''}
              disabled={busy(r)}
              onClick={() => showSample(c.id, false)}
            >
              Full
            </button>
            <button
              className={sample ? 'active' : ''}
              title={r.final.blocked}
              disabled={busy(r) || (!!r.final.blocked && !r.preview)}
              onClick={() => showSample(c.id, true)}
            >
              Sample
            </button>
          </div>
        )}
        <div className="push" />
        {!details && current && c.viz.kind === 'table' && (
          <button className="text-btn" onClick={() => setRaw(!raw)}>
            {raw ? 'Show formatted values' : 'Show raw values'}
          </button>
        )}
        <button className="text-btn" onClick={() => set(!details)}>
          {details ? 'View result' : 'View SQL and source'}
        </button>
        {!details && (
          <ViewSwitch kind={c.viz.kind} choose={(kind) => changeViz(c.id, { kind })} disabled={busy(r)} />
        )}
      </div>
      {r?.error && current && <p className="negative result-error">{r.error}</p>}
      {details ? (
        <div className="trace-panel">
          <h3>SQL · version {c.version}</h3>
          <pre>{c.sql}</pre>
          <ScopeSummary card={c} r={r} />
          <h3>Lineage</h3>
          <p>
            {source?.name} · {int(source?.count ?? 0)} rows · {bytes(source?.size ?? 0)}
            {current?.received !== undefined && <> · {bytes(current.received)} received</>}
          </p>
          <p>
            Quick fingerprint <code>{source?.signature}</code>
          </p>
          {links
            .filter((l) => l.to === c.id)
            .map((l) => (
              <p key={l.id}>
                Derived from {all.find((n) => n.id === l.from)?.title}
                {l.filter ? ' · ' + filterText(l.filter) : ''}
              </p>
            ))}
          <p>
            Budget of {c.settings.seconds} s and {c.settings.memory} MB. Run {current?.runId ?? r?.runId}.
          </p>
        </div>
      ) : (
        <>
          <div className="result-tags">
            {!sample && (
              <span className="complete-range">
                SQL input ·{' '}
                {!c.settings.inputLimit && !c.settings.filters.length && source
                  ? int(source.count) + ' rows in file'
                  : current?.scopeCount !== undefined
                    ? int(current.scopeCount) + ' rows'
                    : c.settings.filters.length
                      ? 'Filtered rows'
                      : 'Limited rows'}
              </span>
            )}
            {sample && (
              <span className="filter-tag warn">Sample · {sampleText(c, current!)} · raw counts</span>
            )}
            {c.settings.filters.map((f, i) => (
              <span key={i} className="filter-tag">
                {filterText(f)}
              </span>
            ))}
            {c.settings.inputLimit && (
              <span className="filter-tag">Input ≤ {int(c.settings.inputLimit)}</span>
            )}
            {current?.grid.partial && (
              <span className="filter-tag warn">
                Text truncated. Select fewer columns or use SUBSTR in SQL.
              </span>
            )}
            {current?.skip && <span className="hint">{current.skip}</span>}
          </div>
          <div className="large-result">
            <CardBody card={c} run={r} large raw={raw} />
          </div>
        </>
      )}
    </Modal>
  )
}
const keys = [
  ['New query', 'Q'],
  ['Skip to results on open', 'Tab · Enter'],
  ['Toggle Canvas and Reader', 'L'],
  ['Search cards and filters', 'Ctrl K'],
  ['Select or pan', 'V / H'],
  ['Place a note', 'N'],
  ['Connect cards', 'C'],
  ['Fit to canvas', 'F'],
  ['Zoom', '+ / −'],
  ['Search columns', '/'],
  ['Toggle data panel', 'B'],
  ['Move selection or view', 'Arrow keys'],
  ['Pan view', 'Alt + arrows'],
  ['Edit selected card', 'Enter'],
  ['Duplicate selection', 'Ctrl D'],
  ['Delete card', 'Del'],
  ['Run query', 'Ctrl Enter'],
  ['Undo or redo', 'Ctrl Z / Ctrl Y'],
  ['Open Parquet', 'Ctrl O'],
  ['Export project JSON', 'Ctrl S'],
  ['Close or deselect', 'Esc'],
]
function Help({ settings = false }: { settings?: boolean }) {
  const [tab, set] = useState(settings ? 2 : 0)
  const v = useApp((s) => s.profile?.engine)
  return (
    <Modal
      title="Help and shortcuts"
      icon={CircleHelp}
      close={close}
      className="help-modal"
      foot={
        <>
          {!portable() && (
            <a className="btn outline" href={offlineDownload} download>
              <Download size={15} />
              Offline version
            </a>
          )}
          <div className="push" />
          <button className="btn primary" onClick={close}>
            Got it
          </button>
        </>
      }
    >
      <nav className="modal-tabs">
        {['Getting started', 'Shortcuts', 'Local engine'].map((k, i) => (
          <button key={k} className={tab === i ? 'active' : ''} onClick={() => set(i)}>
            {k}
          </button>
        ))}
      </nav>
      {tab === 0 ? (
        <div className="help-copy">
          <h3>1. Explore a file</h3>
          {!portable() && (
            <p className="guide-links">
              <a
                className="text-btn"
                href="https://github.com/ej3mpl0/trama#quick-start"
                target="_blank"
                rel="noopener noreferrer"
              >
                <BookOpenText size={15} />
                Quick start
              </a>
              <a
                className="text-btn"
                href="https://github.com/ej3mpl0/trama/blob/main/docs/queries.sql"
                target="_blank"
                rel="noopener noreferrer"
              >
                SQL cookbook
              </a>
              <a className="text-btn" href="./demo.html" target="_blank" rel="noopener noreferrer">
                Watch demo
              </a>
            </p>
          )}
          <p>
            Drop a Parquet file on the canvas or click <b>Open Parquet</b>. Open <b>Preview</b> to see the
            first rows and null counts. Each new file gets its own project.
            {!portable() && (
              <>
                {' '}
                You can also paste a URL with <b>Ctrl V</b> or click <b>Open from URL</b>. Large files need
                HTTP range support and CORS. Trama relays byte ranges for the public ClickHouse example.
              </>
            )}
          </p>
          <h3>2. Run a query</h3>
          <p>
            Click <b>New query</b>. Try a suggested question or write SQL against the view named{' '}
            <code>data</code>. Use <b>Check SQL</b> to review the output names and types. Then click{' '}
            <b>Run</b>.
          </p>
          <pre>SELECT COUNT(*) AS rows{String.fromCharCode(10)}FROM data</pre>
          <p>
            In <b>Scope</b>, input filters and the row limit apply before sampling and SQL. Samples can miss
            rare groups. Click the card status to switch between sample and full results.
          </p>
          <h3>3. Create a branch</h3>
          <p>
            Click a bar or a cell linked to a source column. In <b>Scope</b> you can inspect the filter and
            group the rows by hour, date or another column. Review the SQL and click <b>Run</b>.
          </p>
          <p>
            In the taxi example, choose <b>Chelsea</b> and then <b>Hour of pickup</b>. After running the
            query, click <b>Compare</b> to compare the hourly curve with Midtown. Both branches need full
            results, the same measure and one different equality filter.
          </p>
          <h3>4. Organize and save</h3>
          <p>
            Click a title to see the query. Drag the header to move a card or drag a corner to resize it. Drag
            the background to pan and use the wheel to zoom. To add a note, choose the note tool and click an
            empty spot.
          </p>
          <p>
            <b>Reader</b> displays your cards in one column. Use <b>Ctrl K</b> to search by question, title,
            filter or note. A linked note will flag changes to its source query.
          </p>
          <p>
            Your browser saves applied changes. <b>Export</b> saves a validated draft and creates a JSON copy
            without Parquet rows. Open it again from the project menu.
          </p>
        </div>
      ) : tab === 1 ? (
        <div className="shortcut-list">
          {keys.map(([a, k]) => (
            <div key={k}>
              <span>{a}</span>
              <kbd>{k}</kbd>
            </div>
          ))}
          <small>On macOS you can use ⌘ in place of Ctrl.</small>
        </div>
      ) : (
        <div className="help-copy">
          <h3>DuckDB {v} in your browser</h3>
          <p>
            Queries and local files stay on your device. Trama bundles its dependencies and has no built-in
            telemetry.
            {!portable() && (
              <>
                {' '}
                When you open a URL, the host receives read requests. Trama relays public ClickHouse reads.
                SQL stays in your browser.
              </>
            )}
          </p>
          <h3>Reading and resources</h3>
          <p>
            Queries run one at a time. Canceling stops the worker and releases its memory. Execution time
            excludes queueing and engine startup.
          </p>
          <p>
            Each card stores its filters and sample seed. Complex queries skip sampling. A full result covers
            all rows in scope, including any explicit limits.
          </p>
          <p>
            DuckDB uses 32-bit WebAssembly. If memory runs low, select fewer columns, filter or group rows.
            Charts support up to 60 bars or 500 line points.
          </p>
          <h3>Storage</h3>
          <p>
            Project JSON includes the file reference, schema and canvas. Rows and read permissions stay out of
            the export. Review notes, filters and SQL literals before sharing.
          </p>
          <h3>Components</h3>
          <p>
            Trama 1.2 · DuckDB-Wasm, React, React Flow, D3, CodeMirror, Floating UI, Lucide, IBM Plex and
            Source Serif 4.
          </p>
          <button className="text-btn" onClick={() => void downloadLicenses().catch(errorDialog)}>
            <Download size={14} />
            Third-party licenses
          </button>
          {!portable() && (
            <a
              className="text-btn"
              href="https://github.com/ej3mpl0/trama"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Download size={14} />
              Source code, tests and licenses
            </a>
          )}
        </div>
      )}
    </Modal>
  )
}
export function Dialogs() {
  const d = useApp((s) => s.dialog)
  const source = useApp((s) => s.doc.source),
    profile = useApp((s) => s.profile)
  const c = useApp((s) => (d?.kind === 'details' ? s.doc.cards.find((n) => n.id === d.id) : undefined))
  const r = useApp((s) => (d?.kind === 'details' ? s.runs[d.id] : undefined))
  if (!d) return null
  switch (d.kind) {
    case 'url':
      return <UrlDialog d={d} />
    case 'examples':
      return <Examples />
    case 'projects':
      return <Projects />
    case 'rename':
      return <Rename />
    case 'preview':
      return source && profile ? <Preview source={source} profile={profile} /> : null
    case 'contrast':
      return <Comparison id={d.id} />
    case 'details':
      return c?.type === 'query' ? <ResultDialog card={c} r={r} /> : null
    case 'links':
      return <Links />
    case 'help':
    case 'settings':
      return <Help settings={d.kind === 'settings'} />
    case 'message':
    case 'confirm':
      return (
        <Modal
          title={d.title}
          icon={TriangleAlert}
          close={dismissDialog}
          foot={
            d.kind === 'message' ? (
              <button className="btn primary" onClick={close}>
                Got it
              </button>
            ) : (
              <>
                <button className="btn outline" onClick={dismissDialog}>
                  Cancel
                </button>
                <button
                  className={'btn ' + (d.danger ? 'red' : 'primary')}
                  onClick={() => {
                    close()
                    d.action()
                  }}
                >
                  {d.label}
                </button>
              </>
            )
          }
        >
          <p className="message-text">{d.text}</p>
        </Modal>
      )
  }
}
