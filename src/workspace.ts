import { create } from 'zustand'
import { affectsEvidence, flagNotes, editedLink } from './lib/review'
import {
  blank,
  canLink,
  busy,
  sameFilter,
  getResult,
  noteCard,
  projectDef,
  queryCard,
  initialPageSize,
  queryDef,
  uid,
  type Port,
  type Example,
  type Project,
  type QueryCard,
  type Column,
  type Card,
  type Run,
  type Result,
  type Profile,
  type Viewport,
  type Source,
  type Viz,
  type Filter,
  type Link,
  type NoteCard,
} from './model'
import { invalid } from './lib/validation'
import { makePlot } from './engine/chart'
import { LocalDB, isAbort, message, cancelled } from './engine/queue'
import {
  autosave,
  lastProject,
  readProject,
  getHandle,
  saveHandle,
  pickFile,
  exportProject,
  quickHash,
  fullHash,
  difference,
  type Chosen,
} from './lib/storage'
import { exampleFile, examplePath, engine, portable } from './lib/assets'
import { exampleProject } from './lib/examples'
import { initialReference } from './lib/reference'
import { firstTable, previewSQL } from './lib/firstTable'
import { connectUrl } from './lib/remote'
import { ranged, parseLink, projectLink, hitsUrl } from './lib/ranges'
import { int } from './lib/format'
import type { Suggestion } from './lib/prompt'

export type Tool = 'select' | 'hand' | 'note' | 'link'
export type Dialog =
  | { kind: 'help' | 'examples' | 'projects' | 'rename' | 'preview' | 'settings' | 'links' }
  | { kind: 'url'; value?: string; reconnect?: boolean; error?: string }
  | { kind: 'message'; title: string; text: string }
  | { kind: 'details' | 'contrast'; id: string }
  | {
      kind: 'confirm'
      title: string
      text: string
      label: string
      action: () => void
      danger?: boolean
      dismiss?: () => void
    }
type Inspection = { id: string; state: 'loading' | 'ok' | 'error'; columns?: Column[]; reason?: string }
export type Editor = {
  draft: QueryCard
  inspection?: Inspection
  parent?: string
  mode: 'new' | 'edit' | 'branch'
  tab: 'sql' | 'scope' | 'view'
  dirty?: boolean
  focusQuestion?: boolean
  suggestion?: Suggestion
}
export type Motion = { type: 'fit' | 'restore' | 'node'; id?: string; stamp: number }
type UI = {
  doc: Project
  profile?: Profile
  runs: Record<string, Run | undefined>
  ready: boolean
  starting: boolean
  opening?: string
  sourceError?: string
  address?: string
  sidebar: boolean
  section: 'columns' | 'cards'
  mode: 'auto' | 'reader' | 'canvas'
  compact: boolean
  tool: Tool
  selected?: string
  linkFrom?: string
  dialog?: Dialog
  editor?: Editor
  toast?: { text: string; error: boolean }
  motion?: Motion
  past: Project[]
  future: Project[]
  saved: 'saved' | 'saving' | 'failed'
  stats?: string
  statsError?: string
  statsMs?: number
  hashProgress?: number
}
export const useApp = create<UI>(() => ({
  doc: blank(),
  ready: false,
  starting: true,
  sidebar: typeof window !== 'undefined' ? window.innerWidth > 900 : true,
  runs: {},
  section: 'columns',
  mode: 'auto',
  compact: typeof window !== 'undefined' && window.innerWidth <= 1030,
  tool: 'select',
  past: [],
  future: [],
  saved: 'saved',
}))
export const read = useApp.getState
export const update = useApp.setState
let db: LocalDB | undefined, nextDB: LocalDB | undefined, handle: FileSystemFileHandle | undefined
let generation = 0,
  motionId = 0,
  booted = false
let saveTimer: ReturnType<typeof setTimeout>, toastTimer: ReturnType<typeof setTimeout>
let sourceAbort: AbortController | undefined, hashAbort: AbortController | undefined
let lastError = ''
export function toast(text: string, error = false) {
  clearTimeout(toastTimer)
  update({ toast: { text, error } })
  toastTimer = setTimeout(() => update({ toast: undefined }), error ? 6500 : 3000)
}
export function errorDialog(e: unknown, title = 'Could not complete the operation') {
  if (!isAbort(e)) update({ dialog: { kind: 'message', title, text: message(e) } })
}
export const dialog = (d?: Dialog) => update({ dialog: d })
export function dismissDialog() {
  const d = read().dialog
  dialog()
  if (d?.kind === 'confirm') d.dismiss?.()
}
export const confirmAction = (
  title: string,
  text: string,
  label: string,
  action: () => void,
  danger = false,
  dismiss?: () => void,
) => dialog({ kind: 'confirm', title, text, label, action, danger, dismiss })
export function motion(type: Motion['type'], id?: string) {
  update({ motion: { type, id, stamp: ++motionId } })
}
export function goTo(id: string) {
  update({ selected: id, sidebar: window.innerWidth > 900 && read().sidebar })
  motion('node', id)
}
export const reading = (s: UI) =>
  (s.mode === 'reader' || (s.mode === 'auto' && s.compact)) && s.doc.cards.length > 0
export function setMode(mode: UI['mode']) {
  update({ mode, tool: 'select', linkFrom: undefined, sidebar: window.innerWidth > 900 && read().sidebar })
  const id = read().selected
  if (id) motion('node', id)
}
export const setTool = (t: Tool) => {
  if (reading(read()) && t !== 'select') setMode('canvas')
  update({ tool: t, linkFrom: undefined })
}
export function suggest(suggestion?: Suggestion) {
  const e = read().editor
  if (e) update({ editor: { ...e, suggestion } })
}

export function findCard(id?: string) {
  return read().doc.cards.find((c) => c.id === id)
}
const checkKey = (id: string) => 'describe:' + id
export function cancelCheck() {
  const editor = read().editor
  if (!editor?.inspection) return
  if (editor.inspection.state === 'loading') db?.cancel(checkKey(editor.draft.id))
  update({ editor: { ...editor, inspection: undefined } })
}
export function editDraft(changes: Partial<QueryCard>) {
  if (changes.sql !== undefined || changes.settings) cancelCheck()
  const editor = read().editor
  if (editor)
    update({
      editor: {
        ...editor,
        suggestion:
          changes.sql !== undefined || changes.question !== undefined ? undefined : editor.suggestion,
        draft: { ...editor.draft, ...changes },
        dirty: true,
      },
    })
}
export async function inspectDraft() {
  const active = db,
    e = read().editor
  if (!e || !active || !read().ready) return
  const error = invalid(e.draft)
  if (error) {
    toast(error, true)
    return
  }
  const id = uid()
  const current = () => read().editor?.inspection?.id === id && active === db
  const finish = (result: Omit<Inspection, 'id'>) => {
    if (current()) update({ editor: { ...read().editor!, inspection: { id, ...result } } })
  }
  update({ editor: { ...e, inspection: { id, state: 'loading' } } })
  try {
    if (!(await verifySource()) || !current()) return
    const out = await active.request(checkKey(e.draft.id), { kind: 'describe', card: e.draft })
    if (current() && out.type === 'describe') finish({ state: 'ok', columns: out.columns, reason: out.skip })
  } catch (err) {
    if (isAbort(err)) {
      if (current()) cancelCheck()
    } else finish({ state: 'error', reason: message(err) })
  }
}
export function editTab(tab: Editor['tab']) {
  const e = read().editor
  if (e) update({ editor: { ...e, tab } })
}
export function closeEditor(force = false, next?: () => void) {
  if (!force && read().editor?.dirty) {
    confirmAction(
      'Discard changes',
      'There are unapplied changes. The card and its last result will be preserved.',
      'Discard',
      () => closeEditor(true, next),
      true,
    )
    return
  }
  cancelCheck()
  update({ editor: undefined })
  next?.()
}
export function beforeSwitch(action: () => void) {
  if (read().editor?.dirty) {
    closeEditor(false, action)
    return
  }
  if (read().editor?.inspection?.state === 'loading') cancelCheck()
  action()
}
export async function flush() {
  clearTimeout(saveTimer)
  const p = read().doc
  if (read().starting) return
  try {
    await autosave(p)
    if (read().doc === p) update({ saved: 'saved' })
  } catch (e) {
    if (read().doc === p) update({ saved: 'failed' })
    if (lastError !== message(e)) toast('Could not save in your browser. Export a JSON copy.', true)
    lastError = message(e)
  }
}
function scheduleSave() {
  if (read().starting) return
  update({ saved: 'saving' })
  clearTimeout(saveTimer)
  saveTimer = setTimeout(flush, 180)
}
export function commit(changes: Partial<Project>, history = true) {
  const s = read(),
    doc = { ...s.doc, ...changes, updated: Date.now() }
  if (doc.cards.length > 400 || doc.links.length > 1000) {
    toast('A project supports up to 400 cards and 1,000 links.', true)
    return false
  }
  update({ doc, ...(history ? { past: [...s.past.slice(-59), s.doc], future: [] } : {}) })
  scheduleSave()
  return true
}
export function setView(view: Viewport) {
  const v = read().doc.view
  if (
    [view.x, view.y, view.zoom].some((n) => !Number.isFinite(n)) ||
    (v &&
      v.x === view.x &&
      v.y === view.y &&
      v.zoom === view.zoom &&
      v.width === view.width &&
      v.height === view.height)
  )
    return
  commit({ view }, false)
}
export function patchCard(id: string, p: Partial<Card>, history = true) {
  const current = read().doc
  commit({ cards: current.cards.map((c) => (c.id === id ? ({ ...c, ...p } as Card) : c)) }, history)
}
export function changeNote(id: string, p: Partial<NoteCard>, history = true) {
  patchCard(id, p, history)
}
export function undo(redo = false) {
  if (read().editor?.dirty) {
    closeEditor(false, () => undo(redo))
    return
  }
  const s = read(),
    list = redo ? s.future : s.past,
    prior = list.at(-1)
  if (!prior) return
  cancelCheck()
  const doc = { ...prior, view: s.doc.view, source: s.doc.source, updated: Date.now() }
  const runs = { ...s.runs }
  for (const c of s.doc.cards) {
    const old = doc.cards.find((x) => x.id === c.id)
    if (
      !old ||
      (old.type === 'query' && c.type === 'query' && (c.version !== old.version || c.viz !== old.viz))
    ) {
      db?.cancel(c.id)
      delete runs[c.id]
    }
  }
  update({
    doc,
    runs,
    past: redo ? [...s.past, s.doc] : list.slice(0, -1),
    future: redo ? list.slice(0, -1) : [...s.future, s.doc],
    selected: undefined,
    editor: undefined,
  })
  scheduleSave()
  if (s.ready) for (const c of doc.cards) if (c.type === 'query' && !runs[c.id]) restoreRun(c)
}
export function rename(name: string) {
  const v = name.trim().slice(0, 168)
  if (v) {
    document.title = v + ' · Trama'
    commit({ name: v })
    dialog()
  }
}

function stale(doc: Project) {
  return Object.fromEntries(
    doc.cards
      .filter((c): c is QueryCard => c.type === 'query')
      .map((c) => [
        c.id,
        {
          nodeId: c.id,
          runId: uid(),
          version: c.version,
          phase: 'stale' as const,
          display: 'final' as const,
        },
      ]),
  )
}
function detach() {
  hashAbort?.abort()
  db?.close()
  db = undefined
  handle = undefined
}
type Installation = {
  connection?: LocalDB
  profile?: Profile
  fileHandle?: FileSystemFileHandle
  sourceError?: string
  firstRun?: Run
  address?: string
}
function install(
  doc: Project,
  { connection, profile, fileHandle, sourceError, firstRun, address }: Installation = {},
) {
  detach()
  db = connection
  handle = fileHandle
  const ready = !!db && !!profile
  const initialForm = read().starting && read().dialog?.kind === 'url' ? read().dialog : undefined
  const waiting = stale(doc) as Record<string, Run>
  if (ready && firstRun) waiting[firstRun.nodeId] = firstRun
  if (
    ready &&
    read().starting &&
    doc.source?.example &&
    doc.source.signature === read().doc.source?.signature
  ) {
    for (const card of doc.cards)
      if (card.type === 'query') waiting[card.id].reference = read().runs[card.id]?.reference
  }
  document.title = doc.name + ' · Trama'
  update({
    doc,
    ready,
    profile,
    address,
    sourceError,
    opening: undefined,
    starting: false,
    runs: waiting,
    past: [],
    future: [],
    selected: undefined,
    editor: undefined,
    dialog: initialForm,
    linkFrom: undefined,
    tool: 'select',
    stats: undefined,
    statsMs: undefined,
    statsError: undefined,
    hashProgress: undefined,
    section: 'columns',
    mode: 'auto',
    compact: typeof window !== 'undefined' && window.innerWidth <= 1030,
    sidebar: window.innerWidth > 900 && read().sidebar,
  })
  motion(doc.view ? 'restore' : 'fit')
  scheduleSave()
  if (ready)
    for (const c of doc.cards)
      if (c.type === 'query' && c.id !== firstRun?.nodeId) {
        // Reconnection must never start a saved set of large network scans.
        if (doc.source?.remote?.mode === 'ranges') setRun(c.id, { ...waiting[c.id], phase: 'idle' })
        else restoreRun(c)
      }
}
function beginOpen(label: string) {
  const g = ++generation
  sourceAbort?.abort()
  nextDB?.close()
  nextDB = undefined
  sourceAbort = new AbortController()
  if (!read().starting) {
    cancelAll()
    void flush()
  }
  update({
    opening: label,
    dialog: read().starting && read().dialog?.kind === 'url' ? read().dialog : undefined,
  })
  return { g, signal: sourceAbort.signal }
}
export function cancelOpen() {
  generation++
  sourceAbort?.abort()
  nextDB?.close()
  nextDB = undefined
  update({ opening: undefined, starting: false })
}
function newFileDoc(file: { name: string }) {
  return blank(file.name.replace(/\.(parquet|pq|parq)$/i, '') || 'Untitled')
}
export function newProject() {
  beforeSwitch(() => {
    beginOpen('New project')
    install(blank())
  })
}
export function chooseExample(key: Example) {
  beforeSwitch(() => void load(exampleProject(key), undefined, key))
}
export async function pickProject() {
  try {
    const picked = await pickFile(true)
    const doc = await readProject(picked.file)
    beforeSwitch(() => void load(doc))
  } catch (e) {
    errorDialog(e, 'Could not open project')
  }
}
export async function chooseParquet(reconnect = false) {
  try {
    const picked = await pickFile()
    openChosen(picked, reconnect)
  } catch (e) {
    errorDialog(e, 'Could not open Parquet file')
  }
}
export function openChosen(picked: Chosen, reconnect = false) {
  beforeSwitch(
    () => void load(reconnect ? read().doc : newFileDoc(picked.file), picked, undefined, reconnect),
  )
}
export async function onDropFiles(files: FileList) {
  const file = files[0]
  if (files.length !== 1) {
    toast('Choose one file at a time.', true)
    return
  }
  if (!file) return
  if (/\.(json|trama)$/i.test(file.name)) {
    try {
      const doc = await readProject(file)
      beforeSwitch(() => void load(doc))
    } catch (e) {
      errorDialog(e, 'Could not open project')
    }
  } else openChosen({ file }, !!read().sourceError)
}
export function showLink(value?: string, reconnect = false) {
  if (portable()) return
  const source = read().doc.source
  dialog({
    kind: 'url',
    value: value ?? (reconnect ? (read().address ?? (source?.remote?.hits ? hitsUrl : '')) : ''),
    reconnect,
  })
}
export function openAddress(address: string, reconnect = false) {
  const url = parseLink(address, location.origin)
  beforeSwitch(() => void load(reconnect ? read().doc : blank(), undefined, undefined, reconnect, url.href))
}
export function shareUrl() {
  const address = read().address
  return address ? projectLink(new URL(address), location.href) : undefined
}
export async function copySourceLink() {
  const link = shareUrl()
  if (!link) return
  try {
    await navigator.clipboard.writeText(link)
    toast('Link copied. It opens the Parquet file in Trama without sharing the project.')
  } catch {
    dialog({ kind: 'message', title: 'Source link', text: link })
  }
}
export function reconnectSource() {
  if (read().doc.source?.remote && !portable()) showLink(undefined, true)
  else void chooseParquet(true)
}
export async function requestAccess() {
  if (read().doc.source?.remote && !portable()) return showLink(undefined, true)
  const key = read().doc.source?.fileKey
  if (key)
    try {
      const h = await getHandle(key)
      if (h && (await h.requestPermission({ mode: 'read' })) === 'granted') {
        openChosen({ file: await h.getFile(), handle: h }, true)
        return
      }
    } catch {}
  await chooseParquet(true)
}
export async function load(
  doc: Project,
  picked?: Chosen,
  example?: Example,
  reconnecting = false,
  address?: string,
) {
  const outdated = doc.source
  const key = example ?? (picked || address ? undefined : outdated?.example)
  const { g, signal } = beginOpen(
    address ? 'Connecting to Parquet…' : key ? 'Opening example…' : 'Verifying file…',
  )
  const starting = read().starting
  if (starting) {
    const initial = key ? initialReference(doc, key) : undefined
    update({
      doc: initial ? { ...doc, source: doc.source ?? initial.source } : doc,
      starting: !address,
      runs: { ...stale(doc), ...initial?.runs },
    })
  }
  const ensure = () => {
    if (g !== generation) throw cancelled()
  }
  let connection: LocalDB | undefined
  try {
    if (address) {
      dialog()
      picked = await connectUrl(address, signal, (opening) => {
        if (g === generation) update({ opening })
      })
      ensure()
      if (!reconnecting) doc = newFileDoc(picked.file)
      update({ opening: 'Preparing the first rows…' })
    }
    if (!outdated && !key && !picked) {
      install(doc)
      return
    }
    if (!picked && !key && outdated) {
      if (
        db &&
        !read().address &&
        !outdated.remote &&
        read().doc.source?.signature === outdated.signature &&
        db.file.name === outdated.name
      )
        picked = { file: db.file, handle }
      else if (outdated.fileKey) {
        const h = await getHandle(outdated.fileKey)
        ensure()
        if (h && (await h.queryPermission({ mode: 'read' })) === 'granted')
          picked = { file: await h.getFile(), handle: h }
      }
    }
    ensure()
    if (!picked && !key) {
      install(doc, {
        sourceError:
          outdated?.remote && !portable()
            ? 'Reconnect the URL from ' + outdated.name + ' to query this source.'
            : 'Select ' + outdated?.name + ' again to verify the source and refresh the cards.',
      })
      return
    }
    const file = picked?.file ?? (await exampleFile(key!))
    ensure()
    connection = nextDB = new LocalDB(file)
    const [inspected, signature] = await Promise.all([
      connection.request(
        '__profile',
        { kind: 'inspect' },
        {
          stage: (opening) => {
            if (g === generation) update({ opening })
          },
        },
      ),
      quickHash(file),
    ])
    ensure()
    if (inspected.type !== 'inspect') throw new Error('No schema available.')
    const { profile } = inspected
    const source: Source = {
      name: file.name,
      path: address
        ? new URL(address).origin
        : key
          ? examplePath(key)
          : (!ranged(file) && file.webkitRelativePath) || file.name,
      remote: address
        ? {
            host: new URL(address).host,
            mode: ranged(file) ? 'ranges' : 'memory',
            hits: address === hitsUrl || undefined,
          }
        : undefined,
      size: file.size,
      lastModified: file.lastModified,
      signature,
      columns: profile.columns,
      count: profile.count,
      example: key,
    }
    if (outdated?.sha256 && !ranged(file)) {
      source.sha256 = await fullHash(
        file,
        (n) => {
          if (g === generation)
            update({ opening: 'Verifying SHA-256 · ' + int(n) + ' of ' + int(file.size) + ' bytes' })
        },
        signal,
      )
    }
    ensure()
    const changes = outdated ? difference(outdated, source) : []
    const finish = async () => {
      if (g !== generation) {
        connection?.close()
        return
      }
      if (picked?.handle) {
        source.fileKey =
          outdated?.fileKey &&
          (await getHandle(outdated.fileKey)
            .then((h) => h?.isSameEntry(picked!.handle!))
            .catch(() => false))
            ? outdated.fileKey
            : await saveHandle(picked.handle).catch(() => undefined)
        if (g !== generation) {
          connection?.close()
          return
        }
      }
      nextDB = undefined
      const inspect = !outdated && !reconnecting && (!key || key === 'requests')
      const match = ranged(file)
        ? doc.cards.find(
            (c): c is QueryCard =>
              c.type === 'query' &&
              c.sql === previewSQL(profile) &&
              !c.pending &&
              !c.settings.filters.length &&
              c.settings.inputLimit === null &&
              c.viz.kind === 'table' &&
              !c.settings.sample.enabled &&
              c.settings.pageSize === initialPageSize(profile.columns.length),
          )
        : undefined
      const initial = inspect && !doc.cards.length ? firstTable(profile) : undefined
      const restored = match ? firstTable(profile, match) : undefined
      const project = {
        ...doc,
        source,
        cards: initial
          ? [initial.card]
          : changes.length
            ? flagNotes(doc.cards, doc.links, 'source')
            : doc.cards,
      }
      if (!projectDef.safeParse(project).success) {
        connection?.close()
        update({ opening: undefined, starting: false })
        errorDialog(new Error('The schema or name exceeds the project limits.'))
        return
      }
      install(project, {
        connection,
        profile,
        fileHandle: picked?.handle,
        firstRun: initial?.run ?? restored?.run,
        address,
      })
      if (changes.length && !ranged(file)) toast('Source updated. Cards have been refreshed.')
      else if (inspect || (starting && address)) dialog({ kind: 'preview' })
      else if (ranged(file)) toast('URL connected. Run the cards you want to refresh.')
    }
    if (changes.length) {
      const reason = 'Changes detected in ' + changes.join(', ') + '. Previous results are out of date.'
      if (!reconnecting) install(doc, { sourceError: reason })
      else update({ opening: undefined })
      confirmAction(
        'The source has changed',
        reason +
          '\n\n' +
          outdated!.name +
          ' → ' +
          file.name +
          '\n' +
          int(outdated!.count) +
          ' → ' +
          int(source.count) +
          ' rows. Queries, notes and links will be kept.',
        ranged(file) ? 'Use this source' : 'Use and refresh',
        () => void finish(),
        false,
        () => {
          connection?.close()
          nextDB = undefined
        },
      )
      return
    }
    await finish()
  } catch (e) {
    connection?.close()
    if (g !== generation || isAbort(e)) return
    nextDB = undefined
    if (address) {
      update({
        opening: undefined,
        starting: false,
        dialog: { kind: 'url', value: address, reconnect: reconnecting, error: message(e) },
        ...(starting && outdated ? { sourceError: 'Reconnect the URL to query this source.' } : {}),
      })
      return
    }
    if ((outdated && !picked && !reconnecting) || starting) {
      install(doc, { sourceError: 'Could not verify the source. ' + message(e) })
    } else update({ opening: undefined })
    errorDialog(e, 'Could not connect to the source')
  }
}
function takeAddress() {
  if (portable()) return
  const page = new URL(location.href)
  if ((page.searchParams.get('example') ?? page.searchParams.get('ejemplo')) === 'hits') {
    page.searchParams.delete('example')
    page.searchParams.delete('ejemplo')
    history.replaceState(history.state, '', page.pathname + page.search)
    return hitsUrl
  }
  if (!location.hash.startsWith('#parquet=')) return
  const hash = location.hash.slice(9)
  history.replaceState(history.state, '', location.pathname + location.search)
  try {
    return decodeURIComponent(hash)
  } catch {
    return hash
  }
}
export function start() {
  if (booted) return
  booted = true
  void engine().catch(() => {})
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (read().saved === 'saving') void flush()
    } else void verifySource()
  })
  window.addEventListener('focus', () => void verifySource())
  window.addEventListener('pagehide', () => {
    if (read().saved === 'saving') void flush()
  })
  window.addEventListener('beforeunload', (e) => {
    if (read().editor?.dirty || read().saved === 'failed') {
      e.preventDefault()
      e.returnValue = true
    }
  })
  window.addEventListener('hashchange', () => {
    const address = takeAddress()
    if (address && !read().opening) showLink(address)
  })
  void lastProject()
    .catch(() => null)
    .then(async (p) => {
      if (generation) return
      const address = takeAddress()
      // Only the built-in, fixed public example can open in one click.
      // All other links open a form. No network request until user action.
      if (address === hitsUrl) {
        const previous = p?.source?.remote?.hits ? p : undefined
        await load(previous ?? blank('hits'), undefined, undefined, !!previous, address)
        return
      }
      if (address) showLink(address)
      if (p) await load(p)
      else await load(exampleProject('taxis_nyc'), undefined, 'taxis_nyc')
    })
}
async function verifySource() {
  const active = db,
    source = read().doc.source
  if (!active || !source || source.example || ranged(active.file)) return true
  try {
    if (handle) {
      const f = await handle.getFile()
      if (f.lastModified !== source.lastModified || f.size !== source.size || f.name !== source.name)
        throw new Error('The file changed after it was opened.')
    }
    await active.file.slice(0, 4).arrayBuffer()
    return active === db
  } catch {
    if (active !== db) return false
    cancelCheck()
    detach()
    update({
      dialog: read().dialog?.kind === 'preview' ? undefined : read().dialog,
      sourceError: 'The file changed or is no longer available. Reconnect it to refresh the results.',
      ready: false,
      runs: stale(read().doc),
      stats: undefined,
      profile: undefined,
      hashProgress: undefined,
    })
    return false
  }
}
export async function exportJSON(download = false) {
  if (read().editor?.dirty && !applyEditor(false)) return
  try {
    const text = await exportProject(read().doc, download)
    toast(text)
    await flush()
  } catch (e) {
    errorDialog(e, 'Could not save project')
  }
}
export function getFile() {
  return db?.file && !ranged(db.file) ? db.file : undefined
}
export function cancelStats() {
  db?.cancel('__stats')
  update({ stats: undefined })
}
export async function calculateNulls() {
  const active = db
  if (!active || !(await verifySource())) return
  update({ stats: 'Queued…', statsError: undefined })
  try {
    const out = await active.request(
      '__stats',
      { kind: 'stats' },
      {
        stage: (s) => {
          if (active === db) update({ stats: s })
        },
      },
    )
    if (active !== db || out.type !== 'stats' || !read().profile) return
    update({ profile: { ...read().profile!, fullNulls: out.nulls }, statsMs: out.ms })
  } catch (e) {
    if (active === db && !isAbort(e)) update({ statsError: message(e) })
  } finally {
    if (active === db) update({ stats: undefined })
  }
}
export function cancelHash() {
  hashAbort?.abort()
}
export async function calculateHash() {
  const active = db
  if (!active || !(await verifySource())) return
  hashAbort?.abort()
  const ctl = (hashAbort = new AbortController())
  update({ hashProgress: 0 })
  try {
    const h = await fullHash(
      active.file,
      (n) => {
        if (db === active) update({ hashProgress: n })
      },
      ctl.signal,
    )
    if (db === active && read().doc.source && (await verifySource()))
      commit({ source: { ...read().doc.source!, sha256: h } }, false)
  } catch (e) {
    if (!isAbort(e)) toast('Could not read the file. ' + message(e), true)
  } finally {
    if (hashAbort === ctl) update({ hashProgress: undefined })
  }
}
type Mode = 'both' | 'full' | 'preview' | 'compare'
function setRun(id: string, run: Run | undefined) {
  update((s) => ({ runs: { ...s.runs, [id]: run } }))
}
function restoreRun(c: QueryCard) {
  if (c.pending || read().doc.source?.remote?.mode === 'ranges')
    setRun(c.id, { nodeId: c.id, version: c.version, runId: uid(), phase: 'idle', display: 'final' })
  else void execute(c.id)
}
export async function execute(
  id: string,
  page = 0,
  mode: Mode = 'both',
  total = false,
  preferSample = false,
) {
  const card = findCard(id),
    active = db
  if (!active || !read().ready || card?.type !== 'query') return
  if (card.pending) patchCard(id, { pending: false }, false)
  const { version } = card,
    runId = uid()
  const prior = read().runs[id]
  const keep = prior?.version === version && mode !== 'both' ? prior : undefined
  const origin: Run = {
    nodeId: id,
    version,
    runId,
    phase: 'queued',
    reference: prior?.phase === 'stale' ? prior.reference : undefined,
    page,
    display: mode === 'compare' || mode === 'preview' ? 'preview' : 'final',
    preview: keep?.preview,
    final: keep?.final,
  }
  const current = () => {
    const r = read().runs[id],
      c = findCard(id)
    return db === active && c?.type === 'query' && c.version === version && r?.runId === runId && busy(r)
      ? r
      : undefined
  }
  const refresh = (patch: Partial<Run>) => {
    const r = current()
    if (r) setRun(id, { ...r, ...patch })
  }
  active.cancel(id)
  setRun(id, origin)
  if (!(await verifySource()) || !current()) return
  try {
    const reply = await active.request(
      id,
      {
        kind: 'run',
        card:
          preferSample && !card.settings.sample.enabled
            ? { ...card, settings: { ...card.settings, sample: { ...card.settings.sample, enabled: true } } }
            : card,
        runId,
        page,
        mode,
        total,
      },
      {
        begin: () => refresh({ phase: 'running', stage: 'Checking SQL' }),
        stage: (stage) => refresh({ stage }),
        preview: (result) => {
          if (result.version === version && result.runId === runId)
            refresh({ phase: 'preview', preview: result, display: 'preview' })
        },
      },
    )
    if (reply.type !== 'result' || !current() || !(await verifySource())) return
    const r = reply.result
    if (r.runId !== runId || r.version !== version) return
    const other = reply.mode === 'preview' ? 'preview' : 'final'
    const old = current()?.[other]
    if (r.outputCount === undefined && old?.outputCount !== undefined) r.outputCount = old.outputCount
    refresh({
      phase: 'complete',
      stage: undefined,
      reference: undefined,
      [other]: r,
      display: preferSample && current()?.preview ? 'preview' : other,
    })
  } catch (e) {
    if (!isAbort(e) && current() && (await verifySource()))
      refresh({ phase: 'error', error: message(e), stage: undefined })
  }
}
export function cancelRun(id: string) {
  const r = read().runs[id]
  if (!r || !busy(r)) return
  setRun(id, { ...r, phase: 'cancelled', stage: undefined })
  db?.cancel(id)
}
export function showSample(id: string, sample: boolean) {
  const r = read().runs[id],
    card = findCard(id)
  if (!r || busy(r) || card?.type !== 'query') return
  if (sample && !r.preview && r.final?.blocked) {
    toast(r.final.blocked, true)
    return
  }
  if (sample && !r.preview) {
    void execute(id, 0, 'compare')
    return
  }
  if (!sample && !r.final) {
    void execute(id, 0, 'full')
    return
  }
  setRun(id, { ...r, display: sample ? 'preview' : 'final' })
}
export function movePage(id: string, page: number, total = false) {
  const r = read().runs[id]
  if (!r || busy(r) || page < 0) return
  void execute(id, page, getResult(r) === r.preview ? 'preview' : 'full', total)
}
export function cancelAll() {
  const runs = { ...read().runs }
  for (const [key, r] of Object.entries(runs)) {
    if (r && busy(r)) runs[key] = { ...r, phase: 'cancelled', stage: undefined }
  }
  cancelHash()
  db?.reset()
  update({ runs, stats: undefined })
}
export function rerunAll() {
  for (const c of read().doc.cards) if (c.type === 'query') void execute(c.id)
}
export function openEditor(id: string, tab: Editor['tab'] = 'sql') {
  const c = findCard(id)
  if (c?.type !== 'query') return
  const open = () => {
    dialog()
    update({
      editor: { draft: c, tab, mode: 'edit' },
      tool: 'select',
      selected: id,
      linkFrom: undefined,
      sidebar: window.innerWidth > 900 && read().sidebar,
    })
    motion('node', id)
  }
  if (read().editor?.draft.id === id) {
    editTab(tab)
    return
  }
  beforeSwitch(open)
}
function spaceFor(w: number, h: number, anchor?: Card) {
  const { cards } = read().doc
  if (!cards.length) return { x: 0, y: 0 }
  const ref = anchor ?? cards[cards.length - 1]
  const options = [
    { x: ref.x + ref.w + 88, y: ref.y },
    { x: ref.x, y: ref.y + ref.h + 68 },
    { x: ref.x + ref.w + 88, y: ref.y + ref.h + 68 },
    { x: ref.x - w - 88, y: ref.y },
    { x: ref.x, y: ref.y - h - 68 },
  ]
  const extra = cards.flatMap((c) => [
    { x: c.x + c.w + 88, y: c.y },
    { x: c.x, y: c.y + c.h + 68 },
  ])
  if (!anchor) options.unshift(...extra.sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y)))
  return (
    options
      .concat(extra)
      .find((p) =>
        cards.every(
          (c) => p.x + w + 20 < c.x || p.x > c.x + c.w + 20 || p.y + h + 20 < c.y || p.y > c.y + c.h + 20,
        ),
      ) ?? { x: Math.max(...cards.map((c) => c.x + c.w)) + 88, y: 0 }
  )
}
export function newQuery(template?: QueryCard, question = false) {
  const s = read()
  if (!s.ready) {
    if (s.doc.source) reconnectSource()
    else void chooseParquet()
    return
  }
  beforeSwitch(() => {
    const draft = template ?? queryCard()
    if (!template) draft.settings.pageSize = initialPageSize(s.profile?.columns.length ?? 0)
    if (s.doc.source?.remote?.mode === 'ranges') {
      draft.settings.sample.enabled = false
      draft.settings.network = 256
      draft.settings.seconds = 180
      if (!template && s.profile) draft.sql = previewSQL(s.profile)
    }
    Object.assign(draft, spaceFor(draft.w, draft.h))
    update({
      editor: { draft, tab: 'sql', mode: 'new', focusQuestion: question },
      selected: undefined,
      tool: 'select',
      dialog: undefined,
      linkFrom: undefined,
      sidebar: window.innerWidth > 900 && read().sidebar,
    })
  })
}
export function derive(id: string, value?: Filter) {
  const c = findCard(id)
  if (c?.type !== 'query') return
  if (value && c.settings.filters.length >= 32) {
    toast('This query has 32 filters. Remove one to add another.', true)
    return
  }
  beforeSwitch(() => {
    const draft: QueryCard = {
      ...c,
      ...spaceFor(c.w, c.h, c),
      id: uid(),
      version: 1,
      title: ('Detail · ' + c.title).slice(0, 500),
      question: '',
      settings: { ...c.settings, filters: [...c.settings.filters, ...(value ? [value] : [])] },
    }
    update({
      editor: { draft, mode: 'branch', parent: id, tab: 'scope' },
      selected: id,
      dialog: undefined,
      tool: 'select',
    })
    motion('node', id)
  })
}
function ports(a: Card, b: Card): [Port, Port] {
  const dx = b.x + b.w / 2 - a.x - a.w / 2,
    dy = b.y + b.h / 2 - a.y - a.h / 2
  return Math.abs(dx) > Math.abs(dy)
    ? dx > 0
      ? ['right', 'left']
      : ['left', 'right']
    : dy > 0
      ? ['bottom', 'top']
      : ['top', 'bottom']
}
function linkOf(a: Card, b: Card, filter?: Filter): Link {
  const [sourcePort, targetPort] = ports(a, b)
  return { id: uid(), from: a.id, to: b.id, sourcePort, targetPort, filter }
}
export function applyEditor(run = true) {
  const { editor: e, doc } = read()
  if (!e) return
  if (e.suggestion?.sql) {
    editTab('sql')
    toast('Use or discard the suggestion before continuing. You can also edit the SQL manually.', true)
    return
  }
  if (run && !read().ready) {
    toast('Reconnect the source to run this query.', true)
    return
  }
  const error = invalid(e.draft)
  if (error) {
    toast(error, true)
    return
  }
  const old = findCard(e.draft.id)
  const parsed = queryDef.safeParse(e.draft)
  if (!parsed.success) {
    toast('Invalid settings. Check the filters, sample size and limits.', true)
    return
  }
  cancelCheck()
  const c = parsed.data
  if (!run) c.pending = true
  else delete c.pending
  if (!c.title.trim() || c.title === 'New query')
    c.title =
      c.question.trim().slice(0, 100) ||
      'Query ' + (doc.cards.filter((k) => k.type === 'query').length + Number(!old))
  if (old?.type === 'query') {
    Object.assign(c, { x: old.x, y: old.y, w: old.w, h: old.h, version: old.version + 1 })
  }
  let links = doc.links
  if (e.parent) {
    const parent = findCard(e.parent)
    if (!parent || parent.type !== 'query') {
      toast('The source query is no longer available.', true)
      return
    }
    const newFilter = c.settings.filters.find((f) => !parent.settings.filters.some((g) => sameFilter(g, f)))
    links = [...links, linkOf(parent, c, newFilter)]
  } else if (old?.type === 'query') {
    links = links.map((l) => (l.to === c.id ? editedLink(l, old.settings.filters, c.settings.filters) : l))
  }
  let cards = old ? doc.cards.map((a) => (a.id === c.id ? c : a)) : [...doc.cards, c]
  if (old?.type === 'query' && affectsEvidence(old, c)) cards = flagNotes(cards, links, 'query', old.id)
  if (!commit({ cards, links })) return
  cancelRun(c.id)
  setRun(c.id, undefined)
  update({ editor: undefined, selected: c.id })
  motion('node', c.id)
  if (run) void execute(c.id)
  else
    setRun(c.id, {
      version: c.version,
      phase: read().ready ? 'idle' : 'stale',
      nodeId: c.id,
      runId: uid(),
      display: 'final',
    })
  return true
}
export function changeViz(id: string, patch: Partial<Viz>) {
  const c = findCard(id),
    old = read().runs[id]
  if (c?.type !== 'query' || busy(old)) return
  const viz = { ...c.viz, ...patch }
  if (viz.kind === 'bar' && viz.limit && viz.limit > 60) viz.limit = null
  if (patch.kind === 'line' && !patch.color && ['violet', 'blue'].includes(c.viz.color)) viz.color = 'coral'
  if (patch.kind === 'bar' && !patch.color && ['teal', 'coral'].includes(c.viz.color)) viz.color = 'blue'
  patchCard(id, { viz })
  const editor = read().editor
  if (editor?.draft.id === id && !editor.dirty)
    update({ editor: { ...editor, draft: { ...editor.draft, viz } } })
  if (!read().ready || !old || !getResult(old)) return
  if (viz.kind === 'table') return
  const redraw = (r?: Result) => {
    if (!r) return
    const plot = makePlot(c.sql, viz, r.grid)
    if (plot) return { ...r, plot }
  }
  const final = redraw(old.final),
    preview = redraw(old.preview)
  if ((!old.final || final) && (!old.preview || preview)) {
    setRun(id, { ...old, final, preview })
    return
  }
  // An explicit comparison may exist even when automatic sampling is off.
  // Recompute both on a cache miss and restore the chosen display.
  void execute(id, 0, 'both', false, old.display === 'preview')
}
export function addNote(point?: { x: number; y: number }) {
  beforeSwitch(() => {
    const n = noteCard()
    Object.assign(n, point ?? spaceFor(n.w, n.h, findCard(read().selected)))
    if (!commit({ cards: [...read().doc.cards, n] })) return
    update({ selected: n.id, tool: 'select', editor: undefined })
    if (!point) motion('node', n.id)
  })
}
export function duplicate(id: string) {
  const c = findCard(id)
  if (!c) return
  beforeSwitch(() => {
    const copy = { ...c, ...spaceFor(c.w, c.h, c), id: uid(), title: (c.title + ' · copy').slice(0, 510) }
    if (!commit({ cards: [...read().doc.cards, copy] })) return
    update({ selected: copy.id, editor: undefined })
    motion('node', copy.id)
    if (copy.type === 'query') restoreRun(copy)
  })
}
export function removeCard(id: string) {
  const c = findCard(id)
  if (!c) return
  const { links } = read().doc
  const matched = links.filter((l) => l.from === id || l.to === id)
  const remove = () => {
    db?.cancel(id)
    const s = read()
    commit({
      cards: flagNotes(
        s.doc.cards.filter((n) => n.id !== id),
        s.doc.links,
        'deleted',
        id,
      ),
      links: s.doc.links.filter((l) => l.from !== id && l.to !== id),
    })
    const runs = { ...s.runs }
    delete runs[id]
    update({
      runs,
      editor: s.editor?.draft.id === id || s.editor?.parent === id ? undefined : s.editor,
      selected: undefined,
      linkFrom: undefined,
      tool: 'select',
    })
    toast('Card deleted. You can undo this action.')
  }
  if (matched.length) {
    const names = matched
      .map((l) => (findCard(l.from)?.title || 'Note') + ' → ' + (findCard(l.to)?.title || 'Note'))
      .join('\n')
    confirmAction(
      'Delete “' + c.title + '”',
      'These links will be removed. Other cards keep their SQL and filters.\n\n' + names,
      'Delete card',
      remove,
      true,
    )
  } else if (read().editor?.dirty || (c.type === 'note' && c.text))
    confirmAction(
      'Delete card',
      'This will remove “' + c.title + '” from the canvas.',
      'Delete',
      remove,
      true,
    )
  else remove()
}
export function connect(a: string, b: string, src?: Port, dst?: Port) {
  const ca = findCard(a),
    cb = findCard(b),
    { links } = read().doc
  if (!ca || !cb || !canLink(links, a, b)) {
    toast('This connection already exists or would create a cycle.', true)
    return
  }
  const l = linkOf(ca, cb)
  if (src) l.sourcePort = src
  if (dst) l.targetPort = dst
  commit({ links: [...links, l] })
  setTool('select')
  toast('Cards connected. Each card keeps its own filters.')
}
export function linkClick(id: string) {
  if (read().linkFrom) connect(read().linkFrom!, id)
  else update({ linkFrom: id, selected: id })
}
export function unlink(id: string) {
  commit({ links: read().doc.links.filter((l) => l.id !== id) })
  toast('Connection removed. The card keeps its filters.')
}
export function markSelected(id?: string) {
  if (id && read().tool === 'link') {
    linkClick(id)
    return
  }
  if (
    read().editor?.mode === 'edit' &&
    id &&
    read().editor?.draft.id !== id &&
    findCard(id)?.type === 'query'
  ) {
    openEditor(id)
    return
  }
  update({ selected: id })
}
