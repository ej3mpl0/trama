import { sameFilter, type Filter, type Card, type Link, type QueryCard, type NoteCard } from '../model'
// A note is a human conclusion, never a calculated value. Preserve its text
// and ask the reader to check it again when the underlying evidence changes.
export function affectsEvidence(a: QueryCard, b: QueryCard) {
  const s = a.settings,
    t = b.settings
  return (
    a.sql.trim() !== b.sql.trim() ||
    s.inputLimit !== t.inputLimit ||
    JSON.stringify(s.filters) !== JSON.stringify(t.filters) ||
    JSON.stringify(s.sample) !== JSON.stringify(t.sample) ||
    a.viz.agg !== b.viz.agg ||
    a.viz.limit !== b.viz.limit ||
    ((!!a.viz.limit || a.viz.agg !== 'none') &&
      (a.viz.x !== b.viz.x || a.viz.y !== b.viz.y || a.viz.order !== b.viz.order))
  )
}
export function flagNotes(
  cards: Card[],
  links: Link[],
  why: NonNullable<NoteCard['review']>,
  from?: string,
): Card[] {
  const affected = from ? new Set(links.filter((l) => l.from === from).map((l) => l.to)) : undefined
  return cards.map((c) =>
    c.type === 'note' && (!affected || affected.has(c.id)) ? { ...c, review: why } : c,
  )
}

/** Follow a single replacement of the predicate that generated a branch.
 * Unrelated or ambiguous edits keep the connection but drop its predicate. */
export function editedLink(link: Link, before: Filter[], after: Filter[]): Link {
  const filter = link.filter
  if (!filter || after.some((f) => sameFilter(f, filter))) return link
  const candidates = after.filter(
    (f) => f.column === filter.column && !before.some((old) => sameFilter(old, f)),
  )
  return { ...link, filter: candidates.length === 1 ? candidates[0] : undefined }
}
