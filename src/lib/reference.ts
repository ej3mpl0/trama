import demos from './snapshots.json'
import activity from '../../docs/incident.csv?raw'
import {
  type Source,
  type Run,
  type QueryCard,
  type Project,
  type Page,
  type Plot,
  type Example,
  uid,
} from '../model'

type Snapshot = {
  file: Source
  cards: Array<Pick<QueryCard, 'sql' | 'viz' | 'settings'> & { grid: Page; plot?: Plot }>
}
const bundled = demos as unknown as Record<Exclude<Example, 'requests'>, Snapshot>

// Previews use the same verified results as the three starter projects.
// The fourth series is the Billing column from the checked 24-hour export.
export function exampleSeries(key: Example) {
  return key === 'requests'
    ? Array.from(activity.matchAll(/^"\d{2}:00","(\d+)"/gm), (row) => Number(row[1]))
    : bundled[key].cards[1].plot!.points.map((row) => Number(row[1]))
}

// Only bundled examples can show a reference while the local WASM runtime
// starts. Each snapshot is generated from the real file by scripts/snapshots.
// No saved result of a user file is ever put into this path or into JSON.
export function initialReference(doc: Project, key: Example) {
  if (key === 'requests') return
  const reference = bundled[key]
  const runs: Record<string, Run> = {}
  if (doc.source && doc.source.signature !== reference.file.signature) return
  for (const c of doc.cards) {
    if (c.type !== 'query' || c.pending) continue
    const match = reference.cards.find(
      (q) =>
        q.sql === c.sql &&
        JSON.stringify(q.viz) === JSON.stringify(c.viz) &&
        JSON.stringify(q.settings) === JSON.stringify(c.settings),
    )
    if (!match) continue
    const runId = uid()
    runs[c.id] = {
      nodeId: c.id,
      runId,
      version: c.version,
      display: 'final',
      phase: 'queued',
      reference: { runId, version: c.version, grid: match.grid, plot: match.plot, ms: 0 },
    }
  }
  return { source: reference.file, runs }
}
