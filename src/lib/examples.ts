import {
  blank,
  noteCard,
  queryCard,
  uid,
  type Example,
  type QueryCard,
  type Filter,
  type Link,
  type Column,
} from '../model'
import { ident } from '../engine/sql'

export const catalogue = {
  taxis_nyc: {
    name: 'NYC taxis',
    description: 'Do two neighborhoods share the same rush hour?',
    count: 284760,
    fields: 9,
  },
  sales: {
    name: 'Sales by category',
    description: 'How much revenue has an unknown return status?',
    count: 28912,
    fields: 7,
  },
  sensors: {
    name: 'Sensor network',
    description: 'Which sensor has the most alerts per reading?',
    count: 1000000,
    fields: 6,
  },
  requests: {
    name: 'Service logs',
    description: 'Where and when did HTTP 503 errors spike?',
    count: 34560,
    fields: 4,
  },
}
export const templates = {
  taxis_nyc: {
    main: {
      title: 'Trips by zone',
      question: 'Which zones have the most pickups?',
      sql: 'SELECT zone, COUNT(*) AS trips\nFROM data\nGROUP BY zone\nORDER BY trips DESC',
      x: 'zone',
      y: 'trips',
    },
    detail: {
      title: 'Trips by hour',
      question: 'When do most trips start in Midtown?',
      sql: 'SELECT HOUR(pickup) AS hour,\n       COUNT(*) AS trips\nFROM data\nGROUP BY hour\nORDER BY hour',
      x: 'hour',
      y: 'trips',
    },
    filter: { column: 'zone', op: '=', value: 'Midtown' },
    table: {
      title: 'Zone summary',
      question: 'How do fares and distance vary by pickup zone?',
      sql: 'SELECT zone,\n       COUNT(*) AS trips,\n       ROUND(AVG(fare), 2) AS avg_fare,\n       ROUND(AVG(distance_km), 2) AS avg_km\nFROM data\nGROUP BY zone\nORDER BY trips DESC',
    },
    note: {
      title: 'Rush hour in Midtown',
      text: 'Midtown peaks at 6 PM with 5,676 trips. How does average daily demand change on weekends?',
    },
  },
  sales: {
    main: {
      title: 'Sales by category',
      question: 'Which category generated the most gross revenue?',
      sql: 'SELECT "category", SUM(amount) AS sales\nFROM data\nGROUP BY 1\nORDER BY sales DESC',
      x: 'category',
      y: 'sales',
    },
    detail: {
      title: 'Monthly sales',
      question: 'How do technology sales change through the year?',
      sql: 'SELECT MONTH(date) AS month,\n       SUM(amount) AS sales\nFROM data\nGROUP BY month\nORDER BY month',
      x: 'month',
      y: 'sales',
    },
    filter: { column: 'category', op: '=', value: 'Technology' },
    table: {
      title: 'Regional breakdown',
      question: 'How many orders came from each region?',
      sql: 'SELECT "region", COUNT(*) AS orders,\n       SUM(units) AS units,\n       SUM(amount) AS sales\nFROM data\nGROUP BY 1 ORDER BY sales DESC',
    },
    note: {
      title: 'Year-end review',
      text: 'Technology sales peaked in December. How much revenue still has an unknown return status?',
    },
  },
  sensors: {
    main: {
      title: 'Temperature by sector',
      question: 'Which sector has the highest average temperature?',
      sql: 'SELECT sector,\n       ROUND(AVG(temperature), 1) AS degrees\nFROM data\nGROUP BY sector\nORDER BY degrees DESC',
      x: 'sector',
      y: 'degrees',
    },
    detail: {
      title: 'Temperature by hour (UTC)',
      question: 'When is the East warmest on average (UTC)?',
      sql: 'SELECT HOUR(recorded_at) AS hour,\n       ROUND(AVG(temperature), 2) AS degrees\nFROM data\nGROUP BY hour\nORDER BY hour',
      x: 'hour',
      y: 'degrees',
    },
    filter: { column: 'sector', op: '=', value: 'East' },
    table: {
      title: 'Reading quality',
      question: 'How many temperatures are missing and how many alerts did each sector report?',
      sql: 'SELECT sector, COUNT(*) AS readings,\n       COUNT(*) - COUNT(temperature) AS nulls,\n       COUNTIF(alert) AS alerts\nFROM data\nGROUP BY sector ORDER BY alerts DESC, sector',
    },
    note: {
      title: 'Missing readings',
      text: 'The average excludes 27,133 missing temperatures. Which sensor in the East has the most alerts per reading?',
    },
  },
} as const

export function exampleProject(key: Example) {
  const p = blank(catalogue[key].name)
  // This exercise deliberately starts in the file inspector, like a new
  // Parquet. Its first table comes from the live inspection.
  if (key === 'requests') return p
  const t = templates[key]
  const chart = (spec: typeof t.main | typeof t.detail, x: number, y: number, detail = false): QueryCard => {
    const q = queryCard(x, y)
    q.title = spec.title
    q.question = spec.question
    q.sql = spec.sql
    q.viz = {
      ...q.viz,
      kind: detail ? 'line' : 'bar',
      x: spec.x,
      y: spec.y,
      color: detail ? 'coral' : 'blue',
    }
    q.settings.pageSize = 50
    if (detail) q.settings.filters = [t.filter]
    return q
  }
  const a = chart(t.main, 0, 0)
  const b = chart(t.detail, 578, 30, true)
  const c = { ...queryCard(0, 390), ...t.table, h: 312 }
  c.settings.pageSize = 5
  const d = { ...noteCard(612, 444), ...t.note, w: 426, h: 195 }
  const link = (a: string, b: string, across: boolean, filter?: Filter): Link => ({
    id: uid(),
    from: a,
    to: b,
    sourcePort: across ? 'right' : 'bottom',
    targetPort: across ? 'left' : 'top',
    filter,
  })
  if (typeof window !== 'undefined' && window.innerWidth > 670 && window.innerHeight < 832) {
    a.h = 306
    b.h = 312
    b.y = 26
    c.h = 299
    c.y = 360
    d.y = 413
    d.h = 199
  }
  // Use the available screen when creating a fresh example. A reopened
  // document always keeps the dimensions and positions chosen by its owner.
  if (typeof window !== 'undefined' && window.innerWidth > 1030) {
    if (window.innerWidth < 1240 || window.innerHeight < 755) {
      const w = window.innerWidth < 1240 ? 468 : window.innerWidth < 1350 ? 504 : 580
      a.w = b.w = c.w = w
      b.x = w + (w < 490 ? 62 : 76)
      d.w = Math.round(w * 0.9)
      d.x = b.x + Math.round((w - d.w) / 2)
    }
    if (window.innerHeight < 755) {
      a.h = 276
      b.h = 290
      b.y = 18
      c.y = 316
      d.y = 365
    }
  }
  p.cards = [a, b, c, d]
  p.links = [link(a.id, b.id, true, t.filter), link(a.id, c.id, false), link(b.id, d.id, false)]
  return p
}
export function fromColumn(column: Column, kind: 'count' | 'avg' | 'raw') {
  const q = queryCard()
  const n = ident(column.name)
  if (kind === 'avg') {
    q.title = 'Average of ' + column.name
    q.sql = 'SELECT AVG(' + n + ') AS mean\nFROM data'
  } else if (kind === 'count') {
    const measure = column.name.toLowerCase() === 'rows' ? 'row_count' : 'rows'
    q.title = 'Rows by ' + column.name
    q.sql = 'SELECT ' + n + ', COUNT(*) AS ' + measure + '\nFROM data\nGROUP BY 1\nORDER BY 2 DESC'
    q.viz = { ...q.viz, kind: 'bar', x: column.name, y: measure, limit: 12 }
  } else {
    q.title = column.name
    q.sql = 'SELECT ' + n + '\nFROM data'
  }
  return q
}
