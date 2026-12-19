// Build the one automatic, unfiltered table of a newly chosen Parquet.
// The inspector already executed the projection and counted its rows. Reuse that
// exact first page without scanning the file again or copying its cells.
// A matching unmodified projection can also be reused after reconnection.
import { initialPageSize, queryCard, uid, type Profile, type QueryCard, type Run } from '../model'
import { ident } from '../engine/sql'

export function previewSQL(profile: Profile) {
  if (!profile.projection) return 'SELECT *\nFROM data'
  if (!profile.projection.length) return 'SELECT COUNT(*) AS rows\nFROM data'
  return 'SELECT ' + profile.projection.map((c) => ident(c.name)).join(', ') + '\nFROM data'
}

export function firstTable(profile: Profile, restored?: QueryCard): { card: QueryCard; run: Run } {
  const card = queryCard()
  const summary = profile.projection?.length === 0
  card.title = summary ? 'Row count' : 'Data preview'
  card.question = summary
    ? 'Rows in this Parquet file'
    : profile.projection
      ? 'First rows · ' + profile.projection.length + ' of ' + profile.columns.length + ' columns'
      : 'First rows in the full scope'
  card.sql = previewSQL(profile)
  if (profile.received !== undefined) {
    card.settings.network = 256
    card.settings.seconds = 180
  }
  card.w = 730
  card.h = 418
  card.settings.sample.enabled = false
  card.settings.pageSize = initialPageSize(profile.columns.length)
  if (restored) Object.assign(card, restored)
  const runId = uid()
  const run: Run = {
    nodeId: card.id,
    runId,
    version: card.version,
    display: 'final',
    phase: 'complete',
    page: 0,
    final: {
      runId,
      version: card.version,
      ms: profile.pageMs,
      scopeCount: profile.count,
      outputCount: summary ? 1 : profile.count,
      received: profile.received,
      grid: {
        rows: summary ? [[String(profile.count)]] : profile.rows,
        columns: summary
          ? [{ name: 'rows', type: 'BIGINT' }]
          : (profile.projection ?? profile.columns).map((c) => ({ ...c, origin: c.name })),
        page: 0,
        partial: !!profile.partial,
        more: !summary && profile.rows.length < profile.count,
      },
    },
  }
  return { card, run }
}
