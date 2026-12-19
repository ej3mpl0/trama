import { memo, useMemo, useState } from 'react'
import {
  AlertCircle,
  Braces,
  CalendarDays,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  CircleHelp,
  Clipboard,
  CodeXml,
  Database,
  Download,
  Eye,
  FileJson,
  FilePlus2,
  FolderOpen,
  Hash,
  History,
  Layers3,
  Link2,
  LoaderCircle,
  Maximize2,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  Redo2,
  RefreshCw,
  DownloadCloud,
  BookOpen,
  Workflow,
  Search,
  Github,
  Table2,
  ToggleLeft,
  Type,
  Undo2,
  X,
  Sigma,
  ChartColumn,
  RotateCw,
  Square,
} from 'lucide-react'
import { type Column, numeric, filterText, busy } from '../model'
import { normalized, matchCard, numberOf } from '../lib/analysis'
import {
  dialog,
  update,
  useApp,
  read,
  newProject,
  chooseParquet,
  showLink,
  reconnectSource,
  shareUrl,
  copySourceLink,
  newQuery,
  undo,
  exportJSON,
  rerunAll,
  cancelAll,
  pickProject,
  goTo,
  openEditor,
  requestAccess,
  editTab,
  editDraft,
  getFile,
  toast,
  motion,
  reading,
  setMode,
} from '../workspace'
import { fromColumn } from '../lib/examples'
import { bytes, int, measure } from '../lib/format'
import { download, offlineDownload, portable } from '../lib/assets'
import { ident } from '../engine/sql'
import { Divider, Item, Pop, IconBtn, Logo } from './UI'
import { statusOf } from './Cards'

export function toggleSidebar() {
  update({ sidebar: !read().sidebar })
}
function Modes() {
  const reader = useApp(reading)
  const available = useApp((s) => s.doc.cards.length > 0)
  if (!available) return null
  return (
    <div className="modes" role="group" aria-label="Workspace mode">
      <button
        aria-pressed={!reader}
        title="Move and connect cards (L)"
        aria-label="Canvas"
        onClick={() => setMode('canvas')}
      >
        <Workflow size={16} />
        <span>Canvas</span>
      </button>
      <button
        aria-pressed={reader}
        title="Read results in order (L)"
        aria-label="Reader"
        onClick={() => setMode('reader')}
      >
        <BookOpen size={16} />
        <span>Reader</span>
      </button>
    </div>
  )
}
export function Header() {
  const sidebar = useApp((s) => s.sidebar),
    name = useApp((s) => s.doc.name),
    saved = useApp((s) => s.saved)
  const editing = useApp((s) => !!s.editor?.dirty)
  const active = useApp((s) => Object.values(s.runs).filter(busy).length)
  const back = useApp((s) => s.past.length > 0),
    forward = useApp((s) => s.future.length > 0)
  const ready = useApp((s) => s.ready),
    starting = useApp((s) => s.starting)
  return (
    <header className="topbar">
      <div className={'brand-area ' + (sidebar ? 'with-sidebar' : '')}>
        <Logo />
        {sidebar && (
          <IconBtn
            className="close-side-wide"
            label="Hide columns"
            icon={PanelLeftClose}
            onClick={toggleSidebar}
          />
        )}
      </div>
      {!sidebar && (
        <IconBtn className="open-side" label="Show sidebar" icon={PanelLeftOpen} onClick={toggleSidebar} />
      )}
      <Pop
        label={name + ' · Project menu'}
        cls="project-name"
        width={280}
        trigger={
          <>
            <span>{name}</span>
            <ChevronDown size={16} />
          </>
        }
      >
        {(close) => {
          const act = (fn: () => void) => () => {
            close()
            fn()
          }
          return (
            <>
              <div className="menu-label">Project</div>
              <Item icon={Pencil} onClick={act(() => dialog({ kind: 'rename' }))}>
                Rename
              </Item>
              <Item icon={FilePlus2} onClick={act(newProject)}>
                New project
              </Item>
              <Item icon={History} onClick={act(() => dialog({ kind: 'projects' }))}>
                Local projects
              </Item>
              <Item icon={FolderOpen} onClick={act(() => void pickProject())}>
                Open project JSON
              </Item>
              <Item icon={FileJson} onClick={act(() => void exportJSON(true))} hint="Ctrl S">
                Export project
              </Item>
              <Divider />
              <Item icon={Database} onClick={act(() => void chooseParquet())} hint="Ctrl O">
                Open Parquet
              </Item>
              {!portable() && (
                <Item icon={Link2} onClick={act(() => showLink())} hint="Ctrl V">
                  Open from URL
                </Item>
              )}
              <Item icon={Layers3} onClick={act(() => dialog({ kind: 'examples' }))}>
                Browse examples
              </Item>
              {active > 0 && (
                <Item icon={Square} onClick={act(cancelAll)}>
                  Cancel queries ({active})
                </Item>
              )}
              <Item icon={RotateCw} onClick={act(rerunAll)} disabled={!ready}>
                Refresh cards
              </Item>
              <Item icon={Link2} onClick={act(() => dialog({ kind: 'links' }))}>
                View connections
              </Item>
              <Divider />
              {!portable() && (
                <a className="menu-item" href={offlineDownload} download onClick={close}>
                  <Download size={16} />
                  <span>Download offline app</span>
                </a>
              )}
              <Item icon={CircleHelp} hint="?" onClick={act(() => dialog({ kind: 'help' }))}>
                Help and shortcuts
              </Item>
            </>
          )
        }}
      </Pop>
      <button
        className={'save-status ' + (saved === 'failed' ? 'negative' : '')}
        title={
          editing
            ? 'Apply or run your draft to include it in autosave.'
            : saved === 'saved'
              ? 'Saved to this browser. View local projects.'
              : 'Local save status'
        }
        onClick={() => dialog({ kind: 'projects' })}
      >
        {editing ? (
          <Pencil size={14} />
        ) : saved === 'failed' ? (
          <AlertCircle size={16} />
        ) : saved === 'saving' || starting ? (
          <LoaderCircle size={15} className="spin" />
        ) : (
          <CheckCheck size={16} />
        )}
        <span>
          {starting
            ? 'Opening…'
            : editing
              ? 'Draft'
              : saved === 'saved'
                ? 'Saved'
                : saved === 'failed'
                  ? 'Unsaved'
                  : 'Saving…'}
        </span>
      </button>
      <Modes />
      <div className="top-actions">
        <div className="history">
          <IconBtn label="Undo (Ctrl Z)" icon={Undo2} size={17} disabled={!back} onClick={() => undo()} />
          <IconBtn
            label="Redo (Ctrl Shift Z)"
            icon={Redo2}
            size={17}
            disabled={!forward}
            onClick={() => undo(true)}
          />
        </div>
        <span className="top-divider" />
        <button
          className="btn outline save-button"
          title="Save a JSON copy of this project"
          aria-label="Export project JSON"
          aria-keyshortcuts="Control+s Meta+s"
          onClick={() => void exportJSON()}
          disabled={starting}
        >
          <DownloadCloud size={17} />
          <span>Export</span>
        </button>
        <button
          className="btn primary query-button"
          aria-label="New query"
          disabled={starting}
          onClick={() => newQuery()}
        >
          <Plus size={18} strokeWidth={2.2} />
          <span>New query</span>
        </button>
      </div>
    </header>
  )
}
export function TypeIcon({ column, size = 16 }: { column: Column; size?: number }) {
  const Icon = { time: CalendarDays, number: Hash, text: Type, boolean: ToggleLeft, complex: Braces }[
    measure(column)
  ]
  return <Icon size={size} />
}
export function shortType(type: string) {
  if (/^DECIMAL\(/.test(type)) return 'DECIMAL'
  return type
    .replace('TIMESTAMP WITH TIME ZONE', 'TIMESTAMPTZ')
    .replace(/^(STRUCT|MAP|UNION|ENUM)\(.+$/, '$1')
}
export function openPreview() {
  dialog({ kind: 'preview' })
}
function downloadSource() {
  const file = getFile()
  if (file) download(file, file.name)
}
function SourceBlock() {
  const doc = useApp((s) => s.doc.source),
    ready = useApp((s) => s.ready)
  const starting = useApp((s) => s.starting)
  const fromExample = doc?.example
  if (!doc)
    return (
      <button className="file-entry empty" onClick={() => void chooseParquet()}>
        <FolderOpen size={18} />
        Open Parquet
      </button>
    )
  return (
    <div className="file-group">
      <Pop
        label={doc.name + ' ' + int(doc.count) + ' rows · ' + bytes(doc.size) + ' · Source options'}
        width={252}
        nameFromText
        cls="file-entry"
        trigger={
          <>
            <span className="file-tile">
              <Database size={19} strokeWidth={1.9} />
            </span>
            <span className="file-meta">
              <b title={doc.name}>{doc.name}</b>
              <small>
                {int(doc.count)} rows <em>·</em> {bytes(doc.size)}
              </small>
            </span>
            <ChevronsUpDown size={15} className="drop-icon" />
          </>
        }
      >
        {(close) => (
          <>
            <div className="source-info">
              <b>{doc.name}</b>
              <span>{bytes(doc.size)} · Parquet</span>
              {fromExample && <span>Synthetic example data</span>}
              {doc.remote && (
                <span>
                  {doc.remote.host} · {doc.remote.mode === 'ranges' ? 'Range reads' : 'In memory'}
                </span>
              )}
            </div>
            <Divider />
            <Item
              icon={Eye}
              disabled={!ready}
              onClick={() => {
                close()
                openPreview()
              }}
            >
              Inspect data
            </Item>
            <Item
              icon={RefreshCw}
              onClick={() => {
                close()
                reconnectSource()
              }}
            >
              Reconnect source
            </Item>
            <Item
              icon={FolderOpen}
              onClick={() => {
                close()
                void chooseParquet()
              }}
            >
              Open another Parquet file
            </Item>
            {!portable() && (
              <Item
                icon={Link2}
                onClick={() => {
                  close()
                  showLink()
                }}
              >
                Open from URL
              </Item>
            )}
            {doc.remote && !portable() && shareUrl() && (
              <Item
                icon={Clipboard}
                onClick={() => {
                  close()
                  void copySourceLink()
                }}
              >
                Copy Trama link
              </Item>
            )}
            {fromExample && (
              <Item
                icon={Download}
                disabled={!ready}
                onClick={() => {
                  downloadSource()
                  close()
                }}
              >
                Download example
              </Item>
            )}
          </>
        )}
      </Pop>
      <button
        className="preview-btn"
        aria-label={ready || starting ? 'Preview' : 'Reconnect'}
        disabled={starting}
        onClick={() => (ready ? openPreview() : void requestAccess())}
      >
        {ready || starting ? <Eye size={15} /> : <RefreshCw size={15} />}
        {ready || starting ? 'Preview' : 'Reconnect'}
        <ChevronRight size={15} />
      </button>
    </div>
  )
}

const Field = memo(function Field({ column, index }: { column: Column; index: number }) {
  const profile = useApp((s) => s.profile)
  const ready = useApp((s) => s.ready)
  const editing = useApp((s) => !!s.editor)
  const counted = profile?.fullNulls?.[index]
  const observed = profile?.nulls[index]
  const nulls =
    counted !== undefined
      ? int(counted) + ' nulls in the whole file'
      : observed !== undefined
        ? int(observed) + ' nulls in ' + int(profile!.rows.length) + ' preview rows'
        : 'Unverified'
  return (
    <Pop
      label={column.name + ' ' + shortType(column.type) + ' · ' + nulls}
      nameFromText
      cls="field-item"
      width={258}
      trigger={
        <>
          <TypeIcon column={column} />
          <span className="field-title">{column.name}</span>
          <span className="col-type">{shortType(column.type)}</span>
        </>
      }
    >
      {(close) => {
        const action = (kind: 'avg' | 'count' | 'raw') => () => {
          close()
          newQuery(fromColumn(column, kind))
        }
        return (
          <>
            <div className="source-info">
              <b>{column.name}</b>
              <code>{column.type}</code>
              <span>{nulls}</span>
            </div>
            <Divider />
            {editing && (
              <Item
                icon={CodeXml}
                onClick={() => {
                  close()
                  const sql = read().editor?.draft.sql
                  if (sql !== undefined) {
                    const active = document.querySelector('.cm-editor')
                    if (active) {
                      active.dispatchEvent(new CustomEvent('trama-insert', { detail: ident(column.name) }))
                    } else {
                      editDraft({ sql: sql + ' ' + ident(column.name) })
                      editTab('sql')
                    }
                  }
                }}
              >
                Insert into SQL
              </Item>
            )}
            <Item
              icon={Clipboard}
              onClick={async () => {
                close()
                try {
                  await navigator.clipboard.writeText(ident(column.name))
                  toast('SQL name copied.')
                } catch {
                  toast('Clipboard access is blocked.', true)
                }
              }}
            >
              Copy SQL name
            </Item>
            <Item icon={Table2} onClick={action('raw')} disabled={!ready}>
              Explore column
            </Item>
            <Item icon={ChartColumn} onClick={action('count')} disabled={!ready}>
              Count by value
            </Item>
            {numeric(column.type) && (
              <Item icon={Sigma} onClick={action('avg')} disabled={!ready}>
                Calculate average
              </Item>
            )}
          </>
        )
      }}
    </Pop>
  )
})
function Columns() {
  const source = useApp((s) => s.doc.source)
  const [term, search] = useState('')
  const [max, limit] = useState(100)
  const rows = useMemo(
    () =>
      source?.columns
        .map((c, i) => ({ c, i }))
        .filter(({ c }) => (c.name + ' ' + c.type).toLowerCase().includes(term.toLowerCase())) ?? [],
    [term, source],
  )
  return (
    <>
      <SourceBlock />
      {source && (
        <>
          <div className="field-heading">
            <h3>Columns</h3>
            <span>{source.columns.length}</span>
          </div>
          <label className="search">
            <Search size={15} />
            <input
              type="search"
              placeholder="Search columns"
              aria-label="Search columns"
              value={term}
              onChange={(e) => {
                search(e.target.value)
                limit(100)
              }}
            />
            {term ? (
              <IconBtn icon={X} size={13} label="Clear search" onClick={() => search('')} />
            ) : (
              <kbd>/</kbd>
            )}
          </label>
          <div className="field-list">
            {rows.slice(0, max).map(({ c, i }) => (
              <Field column={c} index={i} key={i} />
            ))}
            {rows.length > max && (
              <button type="button" className="text-btn" onClick={() => limit(max + 100)}>
                Show more columns
              </button>
            )}
            {!rows.length && <p className="muted-para">No matching columns.</p>}
          </div>
        </>
      )}
    </>
  )
}
function CardsList() {
  const cards = useApp((s) => s.doc.cards)
  const runs = useApp((s) => s.runs)
  const selected = useApp((s) => s.selected)
  const links = useApp((s) => s.doc.links)
  const [query, search] = useState('')
  const term = normalized(query.trim())
  const indexed = useMemo(
    () => new Map(cards.map((c, i) => [c.id, { title: c.title, no: numberOf(i) }])),
    [cards],
  )
  const parents = useMemo(() => {
    const m = new Map<string, string[]>()
    for (const l of links) m.set(l.to, [...(m.get(l.to) ?? []), l.from])
    return m
  }, [links])
  const found = cards.filter((c, i) => matchCard(c, term) || numberOf(i) === term)
  const reader = useApp(reading)
  return (
    <div className="cards-panel">
      <div className="row">
        <h3>{cards.length} cards</h3>
        <IconBtn
          icon={Maximize2}
          label="Fit canvas"
          size={15}
          onClick={() => {
            if (reader) setMode('canvas')
            motion('fit')
          }}
        />
      </div>
      <label className="search">
        <Search size={15} />
        <input
          aria-label="Search cards"
          placeholder="Title, note or filter"
          type="search"
          value={query}
          onChange={(ev) => search(ev.target.value)}
          onKeyDown={(ev) => {
            if (ev.key === 'Enter' && found.length) goTo(found[0].id)
          }}
        />
        {query && <IconBtn icon={X} size={13} label="Clear search" onClick={() => search('')} />}
      </label>
      {!found.length && !!cards.length && <p className="muted-para">No matching cards.</p>}
      {found.map((c) => {
        const parent = parents
          .get(c.id)
          ?.map((id) => indexed.get(id)?.no)
          .join(', ')
        const index = indexed.get(c.id)?.no
        return (
          <button
            key={c.id}
            className={'list-card ' + (c.id === selected ? 'active' : '')}
            onClick={() => goTo(c.id)}
            onDoubleClick={() => openEditor(c.id)}
          >
            <span className="ordinal">{index}</span>
            <span>
              <strong>{c.title || 'Note'}</strong>
              {parent && (
                <small className="subtle-parent">
                  From {parent} · {indexed.get(parents.get(c.id)![0])?.title}
                </small>
              )}
              <small>
                {c.type === 'note'
                  ? c.review
                    ? 'Review note'
                    : 'Note'
                  : statusOf(runs[c.id]) +
                    (c.settings.filters.length ? ' · ' + c.settings.filters.map(filterText).join(' · ') : '')}
              </small>
            </span>
            <ChevronRight size={14} />
          </button>
        )
      })}
      {!cards.length && <p className="muted-para">Add a query or a note to the canvas.</p>}
      <button className="btn outline" onClick={() => dialog({ kind: 'links' })}>
        <Link2 size={15} />
        Connections ({links.length})
      </button>
    </div>
  )
}
export function Sidebar() {
  const section = useApp((s) => s.section)
  const count = useApp((s) => s.doc.cards.length)
  const sidebar = useApp((s) => s.sidebar)
  const ready = useApp((s) => s.ready)
  const starting = useApp((s) => s.starting)
  const engine = useApp((s) => s.profile?.engine)
  const docId = useApp((s) => s.doc.id)
  if (!sidebar) return null
  return (
    <>
      <button className="sidebar-cover" onClick={toggleSidebar} aria-label="Return to workspace" />
      <aside className="sidebar">
        <div className="side-top">
          <div className="side-tabs">
            <button
              aria-pressed={section === 'columns'}
              className={section === 'columns' ? 'active' : ''}
              onClick={() => update({ section: 'columns' })}
            >
              Data
            </button>
            <button
              aria-keyshortcuts="Control+k Meta+k"
              aria-pressed={section === 'cards'}
              className={section === 'cards' ? 'active' : ''}
              onClick={() => update({ section: 'cards' })}
            >
              Cards <span>{count}</span>
            </button>
          </div>
          <IconBtn
            className="close-side-compact"
            label="Hide sidebar"
            icon={PanelLeftClose}
            size={16}
            onClick={toggleSidebar}
          />
        </div>
        <div className="side-scroll" key={docId}>
          {section === 'columns' ? <Columns /> : <CardsList />}
        </div>
        <div className="side-bottom">
          <button className="btn outline open-parquet" onClick={() => void chooseParquet()}>
            <FolderOpen size={16} />
            Open Parquet
          </button>
          {!portable() && (
            <button className="side-action" onClick={() => showLink()} aria-keyshortcuts="Control+v Meta+v">
              <Link2 size={16} />
              Open from URL
              <kbd
                aria-hidden="true"
                data-shortcut={/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ V' : 'Ctrl V'}
              />
            </button>
          )}
          <button className="side-action" onClick={() => dialog({ kind: 'examples' })}>
            <Layers3 size={16} />
            Examples
            <ChevronRight size={14} />
          </button>
          <button className="side-action" onClick={() => dialog({ kind: 'help' })}>
            <CircleHelp size={16} />
            Help and shortcuts<kbd>?</kbd>
          </button>
        </div>
        <div className="side-footer">
          <button
            className="local-badge"
            onClick={() => dialog({ kind: 'settings' })}
            title={engine ? 'DuckDB ' + engine + ' · Local queries' : 'About the local engine'}
          >
            <span className={'signal ' + (ready ? 'ready' : '')} />
            <span>{starting ? 'Starting engine' : 'Local DuckDB'}</span>
          </button>
          {!portable() && (
            <a
              className="repo-link"
              href="https://github.com/ej3mpl0/trama"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Trama on GitHub"
            >
              <Github size={15} aria-hidden="true" />
              GitHub
            </a>
          )}
        </div>
      </aside>
    </>
  )
}
