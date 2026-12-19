import { useLayoutEffect, useRef } from 'react'
import { goTo, read, useApp } from '../workspace'

function focusResult(id: string) {
  const card = document.querySelector<HTMLElement>('article[data-result-id="' + CSS.escape(id) + '"]')
  if (!card) return false
  const destination = card.querySelector<HTMLElement>('.plot-area, .grid-scroll, textarea') ?? card
  destination.focus({ preventScroll: true })
  return true
}

/** Keep keyboard focus near a new query without opening a software keyboard on touch. */
export function KeyboardRoute() {
  const keyboard = useRef(false)
  const hasCards = useApp((s) => !!s.doc.cards.length)
  const editorId = useApp((s) => s.editor?.draft.id)
  const tab = useApp((s) => s.editor?.tab)
  const motion = useApp((s) => s.motion)
  const previous = useRef<string | undefined>(undefined)
  useLayoutEffect(() => {
    const key = () => {
      keyboard.current = true
    }
    const pointer = () => {
      keyboard.current = false
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('pointerdown', pointer, true)
    return () => {
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('pointerdown', pointer, true)
    }
  }, [])

  useLayoutEffect(() => {
    const prior = previous.current
    previous.current = editorId
    if (!keyboard.current) return
    const state = read()
    if (editorId) {
      // A user stepping across the three tabs should keep the selected tab.
      if (state.editor?.focusQuestion && tab === 'sql') return
      if (prior === editorId && document.activeElement?.closest('.editor-tabs')) return
      const pane = document.querySelector<HTMLElement>('.editor-scroll')
      const target = pane?.querySelector<HTMLElement>(
        '.breakdown-actions button, input:not(:disabled), select:not(:disabled), textarea:not(:disabled), button:not(:disabled)',
      )
      target?.focus({ preventScroll: true })
      return
    }
    const id = prior ? state.selected : motion?.type === 'node' ? motion.id : undefined
    if (!id && !prior) return
    // React Flow may commit a newly created node one frame after the editor closes.
    let raf = 0
    const focus = (retry: boolean) => {
      const current = read()
      if (!keyboard.current || current.dialog || current.editor || current.selected !== id) return
      if (id && focusResult(id)) return
      if (id && retry) raf = requestAnimationFrame(() => focus(false))
      else document.querySelector<HTMLElement>('main')?.focus({ preventScroll: true })
    }
    raf = requestAnimationFrame(() => focus(true))
    return () => cancelAnimationFrame(raf)
  }, [editorId, tab, motion])

  if (!hasCards || editorId) return null
  return (
    <button
      className="btn primary skip-results"
      onClick={() => {
        const { doc, selected } = read()
        const id = selected ?? doc.cards[0]?.id
        if (id) goTo(id)
      }}
    >
      Skip to results
    </button>
  )
}
