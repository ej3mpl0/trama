import { useCallback, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  ConnectionMode,
  useReactFlow,
  useNodesState,
  useViewport,
  type Edge,
  type EdgeProps,
  type Connection,
  type Viewport,
} from '@xyflow/react'
import {
  Database,
  Filter,
  FolderOpen,
  Hand,
  Link2,
  Minus,
  MousePointer2,
  Plus,
  Scan,
  StickyNote,
  Unlink,
  X,
  Layers3,
  FileWarning,
} from 'lucide-react'
import { type Link, type Card, type Port, type Viewport as SavedView, filterText } from '../model'
import {
  read,
  update,
  useApp,
  patchCard,
  connect,
  addNote,
  markSelected,
  setTool,
  requestAccess,
  chooseParquet,
  showLink,
  dialog,
  motion,
  setView,
  findCard,
  openEditor,
  unlink,
  type Tool,
} from '../workspace'
import { portable } from '../lib/assets'
import { palette, textFor } from './Plot'
import { CardNode, type TramaNode } from './Cards'
import { IconBtn, Item, Pop, useBox, useHotkey, Divider } from './UI'
import '@xyflow/react/dist/style.css'

type TramaEdge = Edge<{ link: Link; note: boolean }, 'line'>
function LinkEdge(p: EdgeProps<TramaEdge>) {
  const [path, x, y] = getBezierPath({ ...p, curvature: 0.38 })
  const l = p.data!.link
  const note = p.data!.note
  const related = useApp((s) => {
    if (!l.filter) return
    const to = s.doc.cards.find((c) => c.id === l.to),
      from = s.doc.cards.find((c) => c.id === l.from)
    return to?.type === 'query' &&
      to.viz.kind !== 'table' &&
      (from?.type !== 'query' || to.viz.color !== from.viz.color)
      ? palette[to.viz.color]
      : palette.coral
  })
  return (
    <>
      <BaseEdge
        path={path}
        interactionWidth={18}
        style={{
          stroke: note ? '#91988d' : (related ?? '#7b8b92'),
          strokeWidth: 1.6,
          strokeDasharray: note ? '5 5' : undefined,
          strokeLinecap: 'round',
        }}
      />
      <EdgeLabelRenderer>
        <div
          className={'edge-link nodrag nopan ' + (l.filter ? 'has-filter' : '')}
          style={{
            color: related ?? '#7b8b92',
            transform: 'translate(-50%,-50%) translate(' + x + 'px,' + y + 'px)',
          }}
        >
          <Pop
            label={l.filter ? 'Filter · ' + filterText(l.filter) : 'Lineage'}
            width={230}
            align="center"
            cls="edge-button"
            trigger={
              l.filter ? (
                <Filter color={textFor(related ?? palette.coral)} size={14} strokeWidth={2.25} />
              ) : (
                <Link2 size={13} />
              )
            }
          >
            {(close) => (
              <>
                <div className="scope-copy">
                  <strong>Derived from</strong>
                  <span>
                    {findCard(l.from)?.title} → {findCard(l.to)?.title}
                  </span>
                  {l.filter && (
                    <span className="filter-inline">
                      <Filter size={13} />
                      {filterText(l.filter)}
                    </span>
                  )}
                  <small>Queries run independently. Editing one leaves the other unchanged.</small>
                </div>
                <Divider />
                {l.filter && (
                  <Item
                    icon={Filter}
                    onClick={() => {
                      openEditor(l.to, 'scope')
                      close()
                    }}
                  >
                    Review filter
                  </Item>
                )}
                <Item
                  icon={Unlink}
                  onClick={() => {
                    unlink(l.id)
                    close()
                  }}
                >
                  Remove link
                </Item>
              </>
            )}
          </Pop>
        </div>
      </EdgeLabelRenderer>
    </>
  )
}
const nodeTypes = { card: CardNode }
const edgeTypes = { line: LinkEdge }
const fitMin = 0.16,
  fitMax = 2.5
function fit(cards: Card[], width: number, height: number): Viewport {
  if (!cards.length) return { x: 0, y: 0, zoom: 1 }
  const x = Math.min(...cards.map((c) => c.x)),
    y = Math.min(...cards.map((c) => c.y))
  const right = Math.max(...cards.map((c) => c.x + c.w))
  const bottom = Math.max(...cards.map((c) => c.y + c.h))
  const pad = width < 640 ? 14 : width < 1090 ? 20 : Math.max(25, Math.min(width * 0.043, 67))
  const h = height - (height < 530 ? 60 : height < 750 ? 68 : 72)
  const zoom = Math.max(
    fitMin,
    Math.min(1.12, (width - 2 * pad) / (right - x), (h - (height < 750 ? 28 : 49)) / (bottom - y)),
  )
  return {
    x: Math.round((width - (right + x) * zoom) / 2),
    y: Math.round((h - (bottom + y) * zoom) / 2 + 4),
    zoom,
  }
}
function narrow(cards: Card[], W: number, H: number) {
  const n = cards[0]
  const zoom = Math.max(fitMin, Math.min(1, (W - 32) / n.w, (H - 118) / n.h))
  return { x: Math.round((W - n.w * zoom) / 2) - n.x * zoom, y: 32 - n.y * zoom, zoom }
}
function restored(view: SavedView, cards: Card[], W: number, H: number) {
  if (!cards.length) return view
  if (view.width === W && view.height === H) return view
  if (W < 625 && (!view.width || view.width >= 625 || view.width > W * 1.1)) return narrow(cards, W, H)
  if (view.width && view.height) {
    if (view.width < 625 && W >= 625) return fit(cards, W, H)
    const zoom = Math.max(fitMin, Math.min(fitMax, view.zoom * Math.min(W / view.width, H / view.height)))
    const x = W / 2 - ((view.width / 2 - view.x) * zoom) / view.zoom
    const y = H / 2 - ((view.height / 2 - view.y) * zoom) / view.zoom
    return { x, y, zoom }
  }
  return view
}
const reduced = () => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 235)
function Zoom() {
  const { zoom } = useViewport()
  const flow = useReactFlow<TramaNode, TramaEdge>()
  const percent = Math.round(zoom * 100)
  return (
    <div className="floatbar zoom-bar">
      <IconBtn
        icon={Minus}
        size={16}
        label="Zoom out (−)"
        disabled={zoom <= fitMin}
        onClick={() => void flow.zoomOut({ duration: reduced() })}
      />
      <Pop
        label={percent + '% · Zoom level'}
        placement="top"
        align="center"
        width={134}
        cls="zoom-value"
        trigger={percent + '%'}
      >
        {(close) => (
          <>
            {[50, 75, 100, 125, 150, 200].map((p) => (
              <Item
                key={p}
                active={p === percent}
                onClick={() => {
                  void flow.zoomTo(p / 100, { duration: reduced() })
                  close()
                }}
              >
                {p}%
              </Item>
            ))}
          </>
        )}
      </Pop>
      <IconBtn
        icon={Plus}
        size={16}
        label="Zoom in (+)"
        disabled={zoom >= fitMax}
        onClick={() => void flow.zoomIn({ duration: reduced() })}
      />
      <i className="bar-divider" />
      <IconBtn icon={Scan} size={18} label="Fit to canvas (F)" onClick={() => motion('fit')} />
    </div>
  )
}
function Toolbar() {
  const tool = useApp((s) => s.tool)
  const from = useApp((s) => s.linkFrom)
  const set = (v: Tool) => setTool(v === tool ? 'select' : v)
  return (
    <>
      {(tool === 'note' || tool === 'link') && (
        <div className="tool-hint">
          <span>
            {tool === 'note'
              ? 'Click the canvas to add a note'
              : from
                ? 'Select the destination card'
                : 'Select the source card'}
          </span>
          <IconBtn label="Cancel tool" icon={X} size={15} onClick={() => setTool('select')} />
        </div>
      )}
      <div className="floatbar toolbar" role="toolbar" aria-label="Canvas tools">
        <IconBtn
          size={19}
          label="Select and move (V)"
          icon={MousePointer2}
          active={tool === 'select'}
          aria-pressed={tool === 'select'}
          onClick={() => setTool('select')}
        />
        <IconBtn
          size={19}
          label="Pan canvas (H)"
          icon={Hand}
          active={tool === 'hand'}
          aria-pressed={tool === 'hand'}
          onClick={() => set('hand')}
        />
        <i className="bar-divider" />
        <IconBtn
          size={19}
          label="Add note (N)"
          icon={StickyNote}
          active={tool === 'note'}
          aria-pressed={tool === 'note'}
          onClick={() => set('note')}
        />
        <IconBtn
          size={19}
          label="Connect cards (C)"
          icon={Link2}
          active={tool === 'link'}
          aria-pressed={tool === 'link'}
          onClick={() => set('link')}
        />
      </div>
    </>
  )
}
function Empty() {
  return (
    <div className="empty-canvas">
      <span className="empty-icon">
        <Database size={32} />
      </span>
      <h2>Open your first Parquet file</h2>
      <p>
        Drop a file on the canvas or choose an example.
        <br />
        Queries run on this device.
      </p>
      <div className="row">
        <button className="btn primary" onClick={() => void chooseParquet()}>
          <FolderOpen size={16} />
          Open Parquet
        </button>
        {!portable() && (
          <button className="btn outline" onClick={() => showLink()}>
            <Link2 size={16} />
            Open from URL
          </button>
        )}
        <button className="btn outline" onClick={() => dialog({ kind: 'examples' })}>
          <Layers3 size={16} />
          Examples
        </button>
      </div>
    </div>
  )
}
export function Canvas() {
  const cards = useApp((s) => s.doc.cards)
  const links = useApp((s) => s.doc.links)
  const selected = useApp((s) => s.selected)
  const tool = useApp((s) => s.tool)
  const request = useApp((s) => s.motion)
  const starting = useApp((s) => s.starting)
  const warning = useApp((s) => s.sourceError)
  const source = useApp((s) => s.doc.source)
  const editing = useApp((s) => !!s.editor)
  const host = useRef<HTMLDivElement>(null)
  const { width, height } = useBox(host)
  const [ready, init] = useState(false)
  const [nodes, setNodes, onNodesChange] = useNodesState<TramaNode>([])
  const flow = useReactFlow<TramaNode, TramaEdge>()
  const done = useRef(-1)
  const previousSize = useRef({ width: 0, height: 0 })
  const beforeEdit = useRef<{ view: Viewport; auto: boolean; id?: string; docId: string } | null>(null)
  const [autoFit, setAutoFit] = useState(true)
  const program = useRef(false)
  const animation = useRef(0)
  const locked = tool !== 'select'
  useLayoutEffect(() => {
    const ports = new Map<string, Port[]>()
    for (const l of links) {
      ports.set(l.from, [...(ports.get(l.from) ?? []), l.sourcePort])
      ports.set(l.to, [...(ports.get(l.to) ?? []), l.targetPort])
    }
    setNodes((prev) => {
      const existing = new Map(prev.map((n) => [n.id, n]))
      return cards.map((card) => {
        const last = existing.get(card.id)
        const chosen = selected === card.id,
          ends = ports.get(card.id) ?? []
        if (
          last &&
          last.data.card === card &&
          last.data.chosen === chosen &&
          last.data.linking === (tool === 'link') &&
          last.data.locked === locked &&
          last.data.ports.join() === ends.join() &&
          last.selected === chosen
        )
          return last
        return {
          id: card.id,
          position: { x: card.x, y: card.y },
          type: 'card' as const,
          width: card.w,
          height: card.h,
          data: { card, ports: ends, chosen, locked, linking: tool === 'link' },
          ariaLabel: card.title,
          selected: chosen,
          zIndex: chosen ? 2 : 1,
          draggable: !locked,
          className: 'flow-' + card.type,
        }
      })
    })
  }, [cards, links, locked, selected, setNodes, tool])
  const edges = useMemo<TramaEdge[]>(() => {
    const notes = new Set(cards.filter((c) => c.type === 'note').map((c) => c.id))
    return links.map((l) => ({
      id: l.id,
      source: l.from,
      sourceHandle: l.sourcePort,
      target: l.to,
      targetHandle: l.targetPort,
      type: 'line',
      data: { link: l, note: notes.has(l.from) || notes.has(l.to) },
    }))
  }, [links, cards])
  const apply = useCallback(
    (v: Viewport, duration = 0) => {
      const ticket = ++animation.current
      program.current = true
      const target = {
        x: Math.round(v.x),
        y: Math.round(v.y),
        zoom: Math.min(fitMax, Math.max(fitMin, v.zoom)),
      }
      void flow.setViewport(target, { duration }).then(() => {
        if (ticket !== animation.current) return
        program.current = false
        const el = host.current
        if (el && !read().starting && !read().editor)
          setView({ ...flow.getViewport(), width: el.clientWidth, height: el.clientHeight })
      })
    },
    [flow],
  )
  useLayoutEffect(() => {
    if (!ready || !width || !height) return
    // A panel and a focus request can arrive in one render. Read the live
    // bounds before the asynchronous ResizeObserver has fired.
    const W = host.current?.clientWidth || width,
      H = host.current?.clientHeight || height
    const first = previousSize.current.width === 0
    const crossed = W < 625 !== previousSize.current.width < 625
    const resized = previousSize.current.width !== W || previousSize.current.height !== H
    previousSize.current = { width: W, height: H }
    const fresh = request && done.current !== request.stamp
    if (fresh) done.current = request.stamp
    const doc = read().doc
    const D = first || resized || starting ? 0 : reduced()
    if (editing && !beforeEdit.current) {
      beforeEdit.current = {
        view: flow.getViewport(),
        auto: autoFit,
        id: read().editor?.mode === 'edit' ? read().editor?.draft.id : undefined,
        docId: doc.id,
      }
      setAutoFit(false)
    }
    if (!editing && beforeEdit.current) {
      const prior = beforeEdit.current
      beforeEdit.current = null
      if (doc.id === prior.docId && (!fresh || (request.type === 'node' && request.id === prior.id))) {
        setAutoFit(prior.auto)
        apply(prior.view, D)
        return
      }
    }
    if (
      ((first && !(fresh && request.type === 'node')) || (fresh && request.type === 'restore')) &&
      doc.view
    ) {
      setAutoFit(false)
      apply(restored(doc.view, cards, W, H))
    } else if (fresh && request.type === 'node' && request.id) {
      const n = findCard(request.id)
      if (!n) return
      // A new branch is most useful with its source still visible. Only
      // widen the frame when the pair will remain large enough to read.
      const relation = !editing && links.find((l) => l.to === n.id && l.filter)
      const parent = relation ? findCard(relation.from) : undefined
      if (parent && W > 850) {
        const pair = fit([parent, n], W, H)
        if (pair.zoom >= 0.805) {
          setAutoFit(false)
          // Include the row below when it fits without reducing legibility.
          const next = cards.filter(
            (c) =>
              c.x >= Math.min(n.x, parent.x) - 2 &&
              c.x + c.w <= Math.max(n.x + n.w, parent.x + parent.w) + 2 &&
              c.y >= Math.min(n.y, parent.y) &&
              c.y + c.h <= Math.min(n.y, parent.y) + 750,
          )
          const withContext = fit([...next, n, parent], W, H)
          apply(withContext.zoom >= Math.min(0.88, pair.zoom * 0.93) ? withContext : pair, D)
          return
        }
      }
      const current = flow.getViewport(),
        pointerWidth = W
      const zoom = Math.max(
        fitMin,
        Math.min(Math.max(0.95, current.zoom), Math.min((pointerWidth - 45) / n.w, (H - 125) / n.h), 1.3),
      )
      let x = (pointerWidth - n.w * zoom) / 2 - n.x * zoom
      let y = (H - 68 - n.h * zoom) / 2 - n.y * zoom
      const left = current.x + n.x * current.zoom,
        top = current.y + n.y * current.zoom
      if (
        left > 14 &&
        top > 15 &&
        left + n.w * current.zoom < W - 14 &&
        top + n.h * current.zoom < H - 63 &&
        current.zoom > 0.71
      )
        return
      setAutoFit(false)
      apply({ x, y, zoom }, D)
    } else if (resized && crossed && !autoFit && !editing && doc.view && cards.length) {
      apply(restored(doc.view, cards, W, H))
    } else if (
      first ||
      (fresh && request.type === 'fit') ||
      (resized && autoFit && !editing) ||
      (starting && cards.length)
    ) {
      setAutoFit(true)
      if (W < 625 && cards.length > 1 && !(fresh && request.type === 'fit' && read().doc.view)) {
        apply(narrow(cards, W, H))
      } else apply(fit(cards, W, H), D)
    }
  }, [width, height, ready, request, starting, flow, apply, autoFit, editing, cards, links])
  useHotkey((e) => {
    if (
      read().dialog ||
      document.querySelector('.pop') ||
      e.defaultPrevented ||
      e.metaKey ||
      e.ctrlKey ||
      (e.target as HTMLElement).closest(
        'input,button,textarea,select,[contenteditable],.grid-scroll,.plot-area',
      )
    )
      return
    const k = e.key
    if (k === '+' || k === '=') {
      e.preventDefault()
      void flow.zoomIn({ duration: 160 })
    } else if (k === '-' || k === '_') {
      e.preventDefault()
      void flow.zoomOut({ duration: 160 })
    } else if (k.startsWith('Arrow')) {
      e.preventDefault()
      const n = findCard(read().selected),
        d = e.shiftKey ? 50 : 12
      const dx = k === 'ArrowRight' ? 1 : k === 'ArrowLeft' ? -1 : 0,
        dy = k === 'ArrowDown' ? 1 : k === 'ArrowUp' ? -1 : 0
      if (n && tool === 'select' && !e.altKey) patchCard(n.id, { x: n.x + dx * d, y: n.y + dy * d })
      else {
        const v = flow.getViewport()
        setAutoFit(false)
        apply({ ...v, x: v.x - dx * 85, y: v.y - dy * 85 }, 100)
      }
    }
  })
  const paneClick = (e: MouseEvent) => {
    if (tool === 'note') {
      const p = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY })
      addNote({ x: p.x - 68, y: p.y - 34 })
      return
    }
    if (tool === 'link') {
      setTool('select')
      return
    }
    if (!read().editor) markSelected()
  }
  const onConnect = useCallback(
    (c: Connection) => connect(c.source, c.target, c.sourceHandle as Port, c.targetHandle as Port),
    [],
  )
  return (
    <main
      ref={host}
      tabIndex={0}
      className={'canvas tool-' + tool + (editing ? ' editing' : '')}
      aria-label="Analysis canvas"
    >
      <ReactFlow<TramaNode, TramaEdge>
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        minZoom={fitMin}
        maxZoom={fitMax}
        connectionMode={ConnectionMode.Loose}
        onInit={() => init(true)}
        onNodesChange={onNodesChange}
        onConnect={onConnect}
        connectOnClick={false}
        connectionRadius={30}
        onNodeDragStart={(_, n) => update({ selected: n.id })}
        onNodeDragStop={(_, n) => {
          patchCard(n.id, { x: Math.round(n.position.x), y: Math.round(n.position.y) })
          setAutoFit(false)
        }}
        onNodeClick={(e, n) => {
          const el = e.target as HTMLElement
          if (el.closest('button,.react-flow__handle')) return
          if (tool === 'select' && el.closest('.card-head h3')) openEditor(n.id)
          else markSelected(n.id)
        }}
        onNodeDoubleClick={(e, n) => {
          if (!(e.target as HTMLElement).closest('button,input,textarea,.plot-area')) openEditor(n.id)
        }}
        onPaneClick={paneClick}
        onMoveStart={(e) => {
          if (e && !program.current) setAutoFit(false)
        }}
        onMoveEnd={(_, v) => {
          if (!program.current && !read().starting && !read().editor) setView({ ...v, width, height })
        }}
        onEdgeClick={(_, e) => {
          if (e.data?.link.filter) openEditor(e.target, 'scope')
          else dialog({ kind: 'links' })
        }}
        nodesDraggable={!locked}
        elementsSelectable={false}
        selectNodesOnDrag={false}
        panOnDrag={true}
        panActivationKeyCode="Space"
        deleteKeyCode={null}
        disableKeyboardA11y
        zoomOnDoubleClick={false}
        onlyRenderVisibleElements={cards.length > 24}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1.35} color="#bbc5bc" />
        <Zoom />
      </ReactFlow>
      <Toolbar />
      {!cards.length && !starting && !source && !warning && <Empty />}
      {!cards.length && source && !warning && !starting && (
        <div className="empty-canvas">
          <h2>Your canvas is ready</h2>
          <p>Choose “New query” to explore {source.name}.</p>
        </div>
      )}
      {warning && (
        <div className="warning-banner">
          <FileWarning size={19} />
          <span>{warning}</span>
          <button className="btn small outline" onClick={() => void requestAccess()}>
            Reconnect
          </button>
        </div>
      )}
    </main>
  )
}
