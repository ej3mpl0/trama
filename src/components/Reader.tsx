import { memo, useLayoutEffect, useRef, useState, useMemo } from 'react'
import { ArrowUpLeft, FileWarning, ListTree, SquarePen } from 'lucide-react'
import { type Card } from '../model'
import { useApp, goTo, update, requestAccess, addNote } from '../workspace'
import { numberOf } from '../lib/analysis'
import { Note, Query } from './Cards'

type Parent = { id: string; name: string }
const none: Parent[] = []
const Entry = memo(function Entry({
  card,
  parents,
  deferred,
}: {
  card: Card
  parents: Parent[]
  deferred: boolean
}) {
  const ref = useRef<HTMLElement>(null)
  const [awake, set] = useState(!deferred)
  const chosen = useApp((s) => s.selected === card.id)
  useLayoutEffect(() => {
    if (!deferred || !ref.current) return
    const io = new IntersectionObserver(([entry]) => set(entry.isIntersecting), { rootMargin: '650px 0px' })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [deferred])
  return (
    <section
      className={
        'read-entry ' + (chosen ? 'current ' : '') + (card.type === 'note' ? 'read-note' : 'read-data')
      }
      ref={ref}
      data-card-id={card.id}
    >
      {parents.length > 0 && (
        <div className="back-links">
          {parents.map((p) => (
            <button key={p.id} onClick={() => goTo(p.id)} title={'Go to ' + p.name}>
              <ArrowUpLeft size={15} />
              <span>From {p.name}</span>
            </button>
          ))}
        </div>
      )}
      <div className="read-sheet">
        {!deferred || awake || chosen ? (
          card.type === 'note' ? (
            <Note card={card} />
          ) : (
            <Query card={card} inReader />
          )
        ) : (
          <span className="dormant">{card.title}</span>
        )}
      </div>
    </section>
  )
})
export function Reader() {
  const docId = useApp((s) => s.doc.id)
  const cards = useApp((s) => s.doc.cards)
  const links = useApp((s) => s.doc.links)
  const request = useApp((s) => s.motion)
  const warning = useApp((s) => s.sourceError)
  const scroll = useRef<HTMLElement>(null)
  const parents = useMemo(() => {
    const names = new Map(cards.map((c, i) => [c.id, numberOf(i) + ' · ' + c.title]))
    const lookup = new Map<string, Parent[]>()
    for (const link of links)
      lookup.set(link.to, [
        ...(lookup.get(link.to) ?? []),
        { id: link.from, name: names.get(link.from) ?? '' },
      ])
    return lookup
  }, [cards, links])
  useLayoutEffect(() => {
    const host = scroll.current
    if (!host) return
    if (request?.type === 'node' && request.id) {
      host.querySelector<HTMLElement>('[data-card-id="' + CSS.escape(request.id) + '"]')?.scrollIntoView({
        block: 'start',
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      })
    } else if (request?.type === 'restore' || request?.type === 'fit') host.scrollTop = 0
  }, [request, docId])
  return (
    <main className="reader" ref={scroll} aria-label="Results reader" tabIndex={0} key={docId}>
      <div className="read-column">
        {warning && (
          <div className="read-warning">
            <FileWarning size={18} />
            <span>{warning}</span>
            <button className="btn small outline" onClick={() => void requestAccess()}>
              Reconnect
            </button>
          </div>
        )}
        <div className="read-head">
          <button onClick={() => update({ sidebar: true, section: 'cards' })}>
            <ListTree size={17} />
            Index · {cards.length} {cards.length === 1 ? 'card' : 'cards'}
          </button>
          <button onClick={() => addNote()}>
            <SquarePen size={16} />
            Add note
          </button>
        </div>
        {cards.map((c) => (
          <Entry key={c.id} card={c} parents={parents.get(c.id) ?? none} deferred={cards.length > 20} />
        ))}
      </div>
    </main>
  )
}
