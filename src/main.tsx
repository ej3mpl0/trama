import { Component, type ReactNode, useEffect, useState, type ErrorInfo } from 'react'
import { createRoot } from 'react-dom/client'
import { ReactFlowProvider } from '@xyflow/react'
import { FileUp, LoaderCircle, CheckCircle2, TriangleAlert, RotateCw, X, Download } from 'lucide-react'
import { Header, Sidebar, toggleSidebar } from './components/Chrome'
import { KeyboardRoute } from './components/KeyboardRoute'
import { Canvas } from './components/Canvas'
import { Reader } from './components/Reader'
import { useHotkey, IconBtn } from './components/UI'
import { EditorPanel } from './components/Editor'
import { Dialogs } from './components/Dialogs'
import {
  useApp,
  start,
  dialog,
  read,
  update,
  onDropFiles,
  cancelOpen,
  execute,
  openEditor,
  markSelected,
  setTool,
  removeCard,
  duplicate,
  motion,
  chooseParquet,
  showLink,
  newQuery,
  undo,
  exportJSON,
  closeEditor,
  applyEditor,
  reading,
  setMode,
} from './workspace'
import { linkText } from './lib/ranges'
import { portable } from './lib/assets'
import './base.css'
import './canvas.css'
import './panels.css'
import './reader.css'

function Keys() {
  useHotkey((e) => {
    const s = read()
    if (e.defaultPrevented || document.querySelector('.pop') || s.dialog || s.starting || e.isComposing)
      return
    const mod = e.metaKey || e.ctrlKey
    const k = e.key.toLowerCase()
    if (s.opening) {
      if (k === 'escape') cancelOpen()
      return
    }
    if (mod && k === 's') {
      e.preventDefault()
      void exportJSON()
      return
    }
    if (mod && k === 'enter' && s.editor) {
      e.preventDefault()
      applyEditor()
      return
    }
    if (k === 'escape') {
      if (s.tool !== 'select') setTool('select')
      else if (s.editor) closeEditor()
      else {
        markSelected()
        ;(document.activeElement as HTMLElement)?.blur?.()
      }
      return
    }
    if (mod && k === 'k' && !(e.target as HTMLElement)?.closest('.cm-editor')) {
      e.preventDefault()
      update({ sidebar: true, section: 'cards' })
      requestAnimationFrame(() =>
        document.querySelector<HTMLInputElement>('.cards-panel .search input')?.focus(),
      )
      return
    }
    if ((e.target as HTMLElement)?.closest('input,textarea,select,[contenteditable],.cm-editor') || e.altKey)
      return
    const btn = (e.target as HTMLElement)?.closest('button')
    if (mod) {
      if (k === 'o') {
        e.preventDefault()
        void chooseParquet()
      } else if (k === 'z' || k === 'y') {
        e.preventDefault()
        undo(e.shiftKey || k === 'y')
      } else if (k === 'd' && s.selected) {
        e.preventDefault()
        duplicate(s.selected)
      } else if (k === 'enter' && s.selected) {
        e.preventDefault()
        void execute(s.selected)
      }
      return
    }
    if (k === '?') dialog({ kind: 'help' })
    if (k === 'delete' || k === 'backspace') {
      if (s.selected && !s.editor) {
        e.preventDefault()
        removeCard(s.selected)
      }
    }
    if (k === 'enter' && !btn && s.selected) {
      e.preventDefault()
      openEditor(s.selected)
    }
    if (k === 'l' && s.doc.cards.length) setMode(reading(s) ? 'canvas' : 'reader')
    if (k === 'n') setTool('note')
    if (k === 'v') setTool('select')
    if (k === 'h') setTool('hand')
    if (k === 'c') setTool('link')
    if (k === 'q') {
      e.preventDefault()
      newQuery()
    }
    if (k === 'f' || k === '0') {
      if (reading(s)) setMode('canvas')
      motion('fit')
    }
    if (k === 'b') toggleSidebar()
    if (k === '/') {
      e.preventDefault()
      update({ sidebar: true, section: 'columns' })
      requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.search input')?.focus())
    }
  })
  return null
}
function App() {
  const opening = useApp((s) => s.opening),
    starting = useApp((s) => s.starting),
    toast = useApp((s) => s.toast)
  const reader = useApp(reading)
  const [drop, dropping] = useState(false)
  useEffect(() => {
    start()
    const paste = (e: ClipboardEvent) => {
      const s = read()
      if (
        portable() ||
        e.defaultPrevented ||
        (s.opening && !s.starting) ||
        s.dialog ||
        document.querySelector('.pop') ||
        (e.target instanceof Element &&
          e.target.closest('input,textarea,select,[contenteditable],.cm-editor'))
      )
        return
      const value = linkText(e.clipboardData?.getData('text/plain') ?? '')
      if (!/^https?:\/\/[^\s]+$/i.test(value)) return
      e.preventDefault()
      showLink(value, !!s.sourceError && !!s.doc.source?.remote)
    }
    document.addEventListener('paste', paste)
    const mq = window.matchMedia('(max-width: 1030px)')
    const sync = () =>
      update({ compact: mq.matches, sidebar: window.innerWidth > 900, tool: 'select', linkFrom: undefined })
    mq.addEventListener('change', sync)
    const panel = window.matchMedia('(max-width: 900px)')
    panel.addEventListener('change', sync)
    return () => {
      document.removeEventListener('paste', paste)
      mq.removeEventListener('change', sync)
      panel.removeEventListener('change', sync)
    }
  }, [])
  return (
    <div
      className={starting ? 'app starting' : 'app'}
      onDragOver={(e) => {
        if (
          e.dataTransfer.types.includes('Files') ||
          (!portable() && e.dataTransfer.types.includes('text/uri-list'))
        ) {
          e.preventDefault()
          dropping(true)
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) dropping(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        dropping(false)
        if (e.dataTransfer.files.length) void onDropFiles(e.dataTransfer.files)
        else if (!portable()) {
          const link = e.dataTransfer
            .getData('text/uri-list')
            .split(/\r?\n/)
            .find((v) => /^https?:\/\//i.test(v))
          if (link) showLink(link)
        }
      }}
    >
      <Keys />
      <KeyboardRoute />
      <Header />
      <div className="workarea">
        <Sidebar />
        {reader ? <Reader /> : <Canvas />}
        <EditorPanel />
      </div>
      {toast && (
        <div className={'toast ' + (toast.error ? 'alert' : '')} role="status">
          {toast.error ? <TriangleAlert size={17} /> : <CheckCircle2 size={17} />}
          <span>{toast.text}</span>
          <IconBtn
            icon={X}
            label="Dismiss notification"
            size={15}
            onClick={() => update({ toast: undefined })}
          />
        </div>
      )}
      {opening && !starting && (
        <div className="opening">
          <div role="status">
            <LoaderCircle className="spin" size={18} />
            {opening}
            <button className="text-btn" onClick={cancelOpen}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {drop && (
        <div className="drop-screen">
          <div>
            <FileUp size={35} />
            <strong>Drop your file here</strong>
            <span>{portable() ? 'Parquet or project JSON' : 'Parquet, URL or project JSON'}</span>
          </div>
        </div>
      )}
      <Dialogs />
    </div>
  )
}
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error.message, info.componentStack)
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="empty-canvas">
        <TriangleAlert size={32} />
        <h2>Canvas interrupted</h2>
        <p>Save a copy of the project and reopen Trama.</p>
        <div className="row">
          <button className="btn outline" onClick={() => void exportJSON(true)}>
            <Download size={16} />
            Download JSON
          </button>
          <button className="btn primary" onClick={() => location.reload()}>
            <RotateCw size={16} />
            Reload
          </button>
        </div>
      </div>
    )
  }
}
createRoot(document.getElementById('root')!).render(
  <Boundary>
    <ReactFlowProvider>
      <App />
    </ReactFlowProvider>
  </Boundary>,
)
