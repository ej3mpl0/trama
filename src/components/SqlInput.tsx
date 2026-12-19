import { useLayoutEffect, useRef } from 'react'
import { EditorState } from '@codemirror/state'
import {
  EditorView,
  lineNumbers,
  highlightActiveLine,
  keymap,
  drawSelection,
  highlightSpecialChars,
} from '@codemirror/view'
import { sql, PostgreSQL } from '@codemirror/lang-sql'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { bracketMatching, HighlightStyle, syntaxHighlighting, indentOnInput } from '@codemirror/language'
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  acceptCompletion,
  closeCompletion,
} from '@codemirror/autocomplete'
import { tags } from '@lezer/highlight'
import { type Column } from '../model'

const highlight = HighlightStyle.define([
  { tag: tags.keyword, color: '#264cab', fontWeight: '610' },
  { tag: tags.operator, color: '#68748c' },
  { tag: tags.string, color: '#047f65' },
  { tag: [tags.number, tags.bool], color: '#aa5c20' },
  { tag: tags.comment, color: '#576664', fontStyle: 'italic' },
  { tag: tags.typeName, color: '#2b70bb' },
  { tag: tags.function(tags.name), color: '#245db0' },
])
const theme = EditorView.theme({
  '&': { backgroundColor: '#f8f9f8', height: '100%' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.75', fontSize: '12.7px', overflow: 'auto' },
  '.cm-gutters': { backgroundColor: '#f8f9f8', borderRight: 'none', fontSize: '11.3px', color: '#5f696a' },
  '.cm-lineNumbers .cm-gutterElement': { padding: '2px 8px 0 6px', minWidth: '28px' },
  '.cm-activeLine': { background: '#efedf92a' },
  '.cm-content': { padding: '11px 4px 12px 0', color: '#252c44', caretColor: '#b13e19' },
  '.cm-line': { padding: '0 6px 0 3px' },
  '.cm-tooltip-autocomplete': {
    fontFamily: 'var(--mono)',
    borderRadius: '8px',
    overflow: 'hidden',
    fontSize: '12px',
    borderColor: '#e2deee',
    boxShadow: '0 6px 20px #241b451a',
  },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: '#203738', color: 'white' },
  '.cm-tooltip-autocomplete ul li': { padding: '5px 9px' },
})
export default function SqlInput({
  text,
  columns,
  change,
}: {
  text: string
  columns: Column[]
  change: (t: string) => void
}) {
  const host = useRef<HTMLDivElement>(null),
    editor = useRef<EditorView | null>(null)
  const notify = useRef(change)
  notify.current = change
  useLayoutEffect(() => {
    const state = EditorState.create({
      doc: text,
      extensions: [
        lineNumbers(),
        history(),
        drawSelection(),
        highlightSpecialChars(),
        highlightActiveLine(),
        bracketMatching(),
        closeBrackets(),
        indentOnInput(),
        theme,
        syntaxHighlighting(highlight),
        EditorView.lineWrapping,
        sql({
          dialect: PostgreSQL,
          upperCaseKeywords: true,
          defaultTable: 'data',
          schema: { data: columns.slice(0, 2000).map((c) => c.name) },
        }),
        autocompletion({ maxRenderedOptions: 32 }),
        keymap.of([
          { key: 'Tab', run: acceptCompletion },
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...historyKeymap,
          ...completionKeymap,
        ]),
        EditorView.contentAttributes.of({
          'aria-label': 'Query SQL',
          spellcheck: 'false',
          autocorrect: 'off',
          autocapitalize: 'off',
        }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) notify.current(update.state.doc.toString())
        }),
      ],
    })
    const view = (editor.current = new EditorView({ state, parent: host.current! }))
    const insert = (e: Event) => {
      const t = (e as CustomEvent<string>).detail
      view.dispatch(view.state.replaceSelection(t))
      view.focus()
    }
    const dismiss = () => closeCompletion(view)
    view.dom.addEventListener('trama-dismiss', dismiss)
    view.dom.addEventListener('trama-insert', insert)
    return () => {
      view.dom.removeEventListener('trama-insert', insert)
      view.dom.removeEventListener('trama-dismiss', dismiss)
      view.destroy()
      editor.current = null
    }
  }, [columns])
  useLayoutEffect(() => {
    const v = editor.current
    if (v && v.state.doc.toString() !== text)
      v.dispatch({
        changes: { from: 0, to: v.state.doc.length, insert: text },
        selection: { anchor: text.length },
      })
  }, [text])
  return <div ref={host} className="sql-box" />
}
