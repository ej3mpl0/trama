import { numeric, temporal, type Column } from '../model'
import { ident } from '../engine/sql'
export type Suggestion = { sql?: string; explanation: string }

const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

function match(name: string, columns: Column[]) {
  const found = columns.filter((c) => normalize(c.name) === name)
  return found.length === 1 ? found[0] : undefined
}

export function suggestions(cols: Column[]) {
  const key = cols.find((c) => c.type === 'VARCHAR') ?? cols[0]
  const amount =
    cols.find((c) => numeric(c.type) && /DECIMAL|FLOAT|DOUBLE/.test(c.type)) ??
    cols.find((c) => numeric(c.type) && c !== key)
  const date = cols.find((c) => temporal(c.type))
  const options = [
    'How many rows are there?',
    key && 'Count by ' + key.name,
    amount && 'Average ' + amount.name + (key && key !== amount ? ' by ' + key.name : ''),
    date && 'Count by ' + (/^TIME( |$)/.test(date.type) ? 'hour' : 'day') + ' of ' + date.name,
  ]
  return options.filter((s): s is string => !!s && s.length <= 240 && !!propose(s, cols).sql)
}

// A deliberately small grammar. Accept one operation, one exact measure and
// one optional grouping. Never infer filters or resolve ambiguous column names.
const operations = [
  [/^(?:average|mean|avg)\b/, 'AVG', 'average'],
  [/^(?:sum|total)\b/, 'SUM', 'sum'],
  [/^(?:maximum|max|highest)\b/, 'MAX', 'maximum'],
  [/^(?:minimum|min|lowest)\b/, 'MIN', 'minimum'],
  [/^(?:how many|number|count)\b/, 'COUNT', 'row count'],
] as const
const rowWords = /^(?:rows?|records?|items?|trips?|orders?|readings?|observations?|events?|hits?|requests?)$/
export function propose(question: string, cols: Column[]): Suggestion {
  const text = normalize(question)
  const help = 'Try “How many rows are there?” or use an exact column name.'
  if (!text) return { explanation: 'Enter a question. ' + help }
  if (
    /[<>=]/.test(question) ||
    /\b(where|between|except|without|only|greater than|less than|filter|first|last|top)\b/.test(text)
  )
    return { explanation: 'Set conditions and limits in Scope or write them in SQL.' }
  const parts = text
    .replace(/^(?:(?:what is|calculate|show me) (?:the )?)/, '')
    .split(/\s+(?:grouped by|by|per|for each)(?:\s+|$)/)
  if (parts.length > 2) return { explanation: 'Choose one grouping column, or use GROUP BY in SQL.' }
  if (parts[1] === '') return { explanation: 'Add a column after the grouping keyword.' }
  const lead = parts[0].replace(/^total (?:number of )?(rows|records)$/, 'count $1')
  const operation = operations.find(([pattern]) => pattern.test(lead))
  if (!operation) return { explanation: 'Choose count, sum, average, minimum or maximum. ' + help }
  const [pattern, fn, description] = operation
  let measure = lead
    .replace(pattern, '')
    .trim()
    .replace(/^of /, '')
    .replace(/ (?:are there|are in the file)$/, '')
  const distinct = /^(?:distinct|unique)(?:\s|$)/.test(measure)
  if (distinct && fn !== 'COUNT')
    return { explanation: 'Use SQL to specify how DISTINCT applies to this measure.' }
  if (distinct) measure = measure.replace(/^(?:distinct|unique)(?: values? of)?\s*/, '')
  const rowCount =
    fn === 'COUNT' && !distinct && (/^(rows|records)$/.test(measure) || (!measure && lead === 'count'))
  const column = rowCount ? undefined : match(measure, cols)
  if (
    !column &&
    !rowCount &&
    (fn !== 'COUNT' || distinct || !rowWords.test(measure) || cols.some((c) => normalize(c.name) === measure))
  )
    return { explanation: 'The measure must match one source column. ' + help }
  if ((fn === 'AVG' || fn === 'SUM') && column && !numeric(column.type))
    return { explanation: 'Choose a numeric column for this measure.' }

  let key = '',
    label = '',
    chronological = false
  const group = parts[1]
  if (group) {
    const exact = match(group, cols)
    const time = /^(hour|day|week|month|year)(?: of (.+))?$/.exec(group)
    if (exact) {
      key = ident(exact.name)
      label = exact.name
      chronological = temporal(exact.type)
    } else if (time && !cols.some((c) => normalize(c.name) === group)) {
      const [, part, name] = time
      const candidates = cols.filter((c) => temporal(c.type) && (!name || normalize(c.name) === name))
      if (candidates.length !== 1)
        return { explanation: 'Specify one date or time column, for example “by day of pickup”.' }
      const date = candidates[0]
      if ((part === 'hour' && date.type === 'DATE') || (part !== 'hour' && /^TIME( |$)/.test(date.type)))
        return {
          explanation:
            '“' + date.name + '” has no ' + part + ' component. Choose a different unit or column.',
        }
      key =
        part === 'hour'
          ? 'HOUR(' + ident(date.name) + ')'
          : "DATE_TRUNC('" + part + "', " + ident(date.name) + ')'
      label = part
      chronological = true
    } else {
      return { explanation: '“' + group + '” does not identify a unique source column. ' + help }
    }
  }

  const arg = column ? (distinct ? 'DISTINCT ' : '') + ident(column.name) : '*'
  const result =
    fn === 'COUNT'
      ? distinct
        ? 'distinct_values'
        : column
          ? 'non_null'
          : 'rows'
      : fn.toLowerCase() + '_' + column!.name
  const alias = normalize(label) === normalize(result) ? result + '_value' : result
  const sql =
    'SELECT ' +
    (key ? key + (key.startsWith('"') ? '' : ' AS ' + ident(label)) + ',\n       ' : '') +
    fn +
    '(' +
    arg +
    ') AS ' +
    ident(alias) +
    '\nFROM data' +
    (key ? '\nGROUP BY 1\nORDER BY ' + (chronological ? '1' : '2 DESC, 1') : '')
  const action = fn === 'COUNT' && column ? (distinct ? 'distinct count' : 'non-null count') : description
  return {
    sql,
    explanation:
      'Computes the ' +
      action +
      (column ? ' of “' + column.name + '”' : '') +
      (key ? ' by ' + label : '') +
      '. ' +
      (column ? 'Ignores nulls in the measure. ' : '') +
      'Uses this card’s input filters.',
  }
}
