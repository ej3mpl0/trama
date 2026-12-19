// DuckDB parses both the user's statement and our inline translation. Only a
// deliberately small analytical language is accepted at the worker boundary.
import { noValue, numeric, scalar, type Column, type Filter, type Settings, type Viz } from '../model'

export function ident(s: string) {
  if (s.includes('\0')) throw new Error('The identifier contains a null byte.')
  return '"' + s.replaceAll('"', '""') + '"'
}
export function literal(s: string) {
  if (s.includes('\0')) throw new Error('The filter contains a null byte.')
  return "'" + s.replaceAll("'", "''") + "'"
}
function condition(f: Filter, schema: Column[]) {
  const col = schema.find((c) => c.name === f.column)
  if (!col) throw new Error('Filter column “' + f.column + '” is missing from this source.')
  const n = ident(col.name)
  if (noValue(f.op)) return n + (f.op === 'is null' ? ' IS NULL' : ' IS NOT NULL')
  if (!scalar(col.type))
    throw new Error('This type needs an explicit SQL filter. You can also filter for nulls.')
  const val = literal(f.value)
  if (f.op === 'contains' || f.op === 'starts with')
    return (f.op === 'contains' ? 'contains' : 'starts_with') + '(CAST(' + n + ' AS VARCHAR), ' + val + ')'
  const op = ['=', '<>', '<', '<=', '>', '>='].find((v) => v === f.op)
  if (!op) throw new Error('Invalid operator.')
  // DuckDB can silently round a string compared with an integral column.
  if (
    /^(U?(TINY|SMALL|BIG|HUGE)?INT(EGER)?|BIGNUM|VARINT)$/i.test(col.type) &&
    !/^[-+]?\d+$/.test(f.value.trim())
  )
    throw new Error('The filter for “' + col.name + '” requires an integer.')
  if (/^DECIMAL/i.test(col.type)) {
    const digits = Number(col.type.match(/,\s*(\d+)\)/)?.[1] ?? 0)
    if (!/^[-+]?\d+(\.\d*)?$/.test(f.value.trim()) || (f.value.trim().split('.')[1]?.length ?? 0) > digits)
      throw new Error(
        'The filter for “' + col.name + '” accepts up to ' + digits + ' decimal places. Use a decimal point.',
      )
  }
  return n + ' ' + op + ' ' + val
}
export function scopeSQL(s: Settings, columns: Column[]) {
  const where = s.filters.map((f) => condition(f, columns)).join(' AND ')
  return (
    "SELECT * FROM read_parquet('source.parquet', hive_partitioning = false)" +
    (where ? ' WHERE ' + where : '') +
    (s.inputLimit ? ' LIMIT ' + s.inputLimit : '')
  )
}
export function samplingSQL(scope: string, sample: Settings['sample'], projection = '*') {
  const method = sample.unit === 'rows' ? 'reservoir' : 'bernoulli'
  const unit = sample.unit === 'rows' ? 'ROWS' : 'PERCENT'
  return (
    'SELECT ' +
    projection +
    ' FROM (' +
    scope +
    ') AS scoped_rows USING SAMPLE ' +
    method +
    '(' +
    sample.size +
    ' ' +
    unit +
    ') REPEATABLE(' +
    sample.seed +
    ')'
  )
}
export function stripDelimiter(sql: string, tokens: { offsets: number[]; types: number[] }) {
  // Offsets from the DuckDB lexer are UTF-8 byte offsets, even for quoted UTF‑8 names.
  const enc = new TextEncoder().encode(sql)
  const semis = tokens.offsets.filter((at, i) => tokens.types[i] === 3 && enc[at] === 59)
  if (!tokens.offsets.length || semis.length > 1 || (semis.length && semis[0] !== tokens.offsets.at(-1)))
    throw new Error('Write a single SELECT or WITH query against data.')
  return (semis.length ? new TextDecoder().decode(enc.subarray(0, semis[0])) : sql).trim()
}

const allowed = new Set(
  (
    'count count_star countif count_if sum sum_no_overflow sumkahan fsum favg avg mean median min max min_by max_by ' +
    'stddev stddev_pop stddev_samp variance var_pop var_samp covar_pop covar_samp corr sem mad mode ' +
    'approx_count_distinct approx_quantile approx_top_k quantile quantile_disc quantile_cont reservoir_quantile ' +
    'arg_min arg_max first last any_value arbitrary bool_and bool_or bit_and bit_or bit_xor string_agg group_concat ' +
    'list array_agg histogram product geometric_mean entropy kurtosis skewness weighted_avg ' +
    'row_number rank dense_rank percent_rank cume_dist ntile lag lead first_value last_value nth_value fill ' +
    'abs round round_even floor ceil ceiling trunc sign sqrt cbrt exp ln log log2 log10 pow power degrees radians ' +
    'cos sin tan pi acos asin atan atan2 mod greatest least clamp bit_count isfinite isinf isnan ' +
    'if ifnull nullif coalesce grouping grouping_id ' +
    'lower upper trim ltrim rtrim left right substr substring strpos instr position length len char_length octet_length ' +
    'starts_with ends_with contains prefix suffix concat concat_ws reverse replace split_part string_split str_split ' +
    'regexp_matches regexp_replace regexp_extract regexp_full_match strip_accents nfc_normalize format printf ' +
    'year month day hour minute second epoch epoch_ms epoch_ns epoch_us yearweek dayofweek dayofmonth dayofyear ' +
    'isodow isoyear week weekofyear weekday quarter monthname dayname last_day century decade millisecond microsecond ' +
    'date_part date_trunc date_diff date_sub date_add datediff datepart datetrunc age time_bucket strftime strptime ' +
    'try_strptime make_date make_time make_timestamp to_timestamp timezone to_days to_hours to_months to_years ' +
    'to_minutes to_seconds to_weeks to_milliseconds to_microseconds ' +
    'typeof json_extract json_extract_string json_value json_type json_array_length json_valid to_json array_length ' +
    'list_count list_sum list_avg list_min list_max list_contains list_extract array_extract struct_extract ' +
    'map_extract list_slice hash hex base64 encode decode unnest ' +
    '+ - * / // % ** ^ & | ~ ~~~ || ~~ !~~ ~~* !~~* -> ->> << >>'
  ).split(/\s+/),
)

// DuckDB folds only ASCII letters in identifiers. JavaScript's full
// toLowerCase would silently merge two legal columns such as AÑO and año.
function identifierKey(name: string) {
  return name.replace(/[A-Z]/g, (ch) => ch.toLowerCase())
}

type Tree = Record<string, unknown>
function object(o: unknown): o is Tree {
  return !!o && typeof o === 'object' && !Array.isArray(o)
}
const only = 'Only one read-only SELECT or WITH query on “data” is allowed.'
const sourceError = 'The only permitted source is “data”. Choose a Parquet file in the Data panel.'
const skipReason =
  'Multiple references, windows, subqueries and CTEs require a full run. Sampling was skipped.'
type Analysis = { skip?: string; refs?: string[]; origins?: Array<string | undefined> | '*' }
export function validateAST(raw: unknown): Analysis {
  if (!object(raw)) throw new Error(only)
  if (raw.error) {
    if (raw.error_type === 'not implemented') throw new Error(only)
    throw new Error(
      'Syntax error' +
        (raw.position ? ' at position ' + raw.position : '') +
        '. ' +
        String(raw.error_message ?? only),
    )
  }
  if (!Array.isArray(raw.statements) || raw.statements.length !== 1 || !object(raw.statements[0]))
    throw new Error(only)
  const root = raw.statements[0].node
  if (!object(root) || !['SELECT_NODE', 'SET_OPERATION_NODE'].includes(String(root.type)))
    throw new Error(only)
  let references = 0,
    complex = false,
    nodes = 0,
    wildcard = false
  const refs = new Set<string>()
  const aliases = new Set<string>(['data'])
  function visit(value: unknown, ctes: Set<string>, depth: number) {
    if (depth > 96 || ++nodes > 32000)
      throw new Error('This query is too complex. Split it into smaller steps.')
    if (Array.isArray(value)) {
      for (const v of value) visit(v, ctes, depth + 1)
      return
    }
    if (!object(value)) return
    const type = value.type
    if (type === 'SELECT_NODE' || type === 'SET_OPERATION_NODE') {
      if (value !== root || type === 'SET_OPERATION_NODE') complex = true
      if (object(value.cte_map) && Array.isArray(value.cte_map.map)) {
        ctes = new Set(ctes)
        for (const entry of value.cte_map.map) {
          if (!object(entry) || typeof entry.key !== 'string') throw new Error(only)
          const name = identifierKey(entry.key)
          if (
            !/^[\p{L}_][\p{L}_\d]*$/u.test(name) ||
            /^(data$|duckdb|sqlite|information_schema|pg_|__)/.test(name)
          )
            throw new Error('Use a simple CTE name other than “data”.')
          visit(entry.value, ctes, depth + 1)
          ctes.add(name)
        }
        complex = true
      }
    }
    if (type === 'BASE_TABLE') {
      const name = identifierKey(String(value.table_name))
      if (value.schema_name || value.catalog_name || value.at_clause) throw new Error(sourceError)
      if (typeof value.alias === 'string') aliases.add(identifierKey(value.alias))
      if (name === 'data') references++
      else if (!ctes.has(name)) throw new Error(sourceError)
    }
    if (type === 'JOIN' || value.class === 'SUBQUERY' || value.class === 'WINDOW') complex = true
    if (
      [
        'TABLE_FUNCTION',
        'PIVOT',
        'EXPRESSION_LIST',
        'RECURSIVE_CTE_NODE',
        'CTE_NODE',
        'SHOW_REF',
        'COLUMN_DATA',
        'DELIM_GET',
        'LAMBDA',
        'BOUND_SUBQUERY',
      ].includes(String(type)) ||
      value.class === 'PARAMETER'
    )
      throw new Error(sourceError)
    if (value.sample)
      throw new Error('Set the sample in “Scope and sampling” to distinguish it from the full result.')
    if (value.class === 'FUNCTION' || value.class === 'WINDOW' || value.function_name !== undefined) {
      const name = identifierKey(String(value.function_name))
      if (
        !allowed.has(name) ||
        value.catalog ||
        (value.schema && value.schema !== 'main') ||
        value.export_state
      )
        throw new Error('Function disabled for local queries · ' + name + '.')
      if (name === 'unnest' || name.startsWith('approx_') || name === 'reservoir_quantile') complex = true
    }
    // A DuckDB positional reference (#1, #2…) is bound to the original column order.
    // Pruning even a single preceding column would silently change its meaning.
    if (value.class === 'STAR' || value.class === 'POSITIONAL_REFERENCE') wildcard = true
    if (value.class === 'COLUMN_REF' && Array.isArray(value.column_names)) {
      const name = identifierKey(String(value.column_names[0]))
      if (value.column_names.length !== 1) wildcard = true
      if (/^current_(time|date|timestamp)$|^localtimestamp$/i.test(name)) complex = true
      refs.add(name)
    }
    for (const [key, v] of Object.entries(value)) if (key !== 'cte_map') visit(v, ctes, depth + 1)
  }
  visit(root, new Set(), 0)
  if (!references) throw new Error('This query must read the source. Include FROM data.')
  if (complex || references !== 1) return { skip: skipReason }
  // Only direct source columns can seed a branch. An expression can have
  // exactly the same alias as a source column without referring to it.
  let origins: Analysis['origins']
  if (Array.isArray(root.select_list)) {
    const list = root.select_list
    if (
      list.length === 1 &&
      object(list[0]) &&
      list[0].class === 'STAR' &&
      Object.keys(list[0]).every((k) =>
        ['class', 'type', 'query_location', 'relation_name', 'exclude_list'].includes(k),
      )
    ) {
      origins = '*'
    } else if (!wildcard) {
      origins = list.map((item) =>
        object(item) &&
        item.class === 'COLUMN_REF' &&
        Array.isArray(item.column_names) &&
        item.column_names.length === 1
          ? String(item.column_names[0])
          : undefined,
      )
    }
  }
  return { origins, refs: wildcard || [...aliases].some((name) => refs.has(name)) ? undefined : [...refs] }
}
export const maxPoints = (v: Viz) => (v.kind === 'bar' ? 60 : 500)
export function axes(v: Viz, columns: Column[]) {
  const x = columns.find((c) => c.name === v.x && scalar(c.type))?.name
  const y = columns.find((c) => c.name === v.y && (v.agg === 'count' || numeric(c.type)))?.name
  const guessX =
    columns.find((c) => !numeric(c.type) && scalar(c.type)) ?? columns.find((c) => scalar(c.type))
  const guessY = columns.find((c) => numeric(c.type) && c.name !== (x ?? guessX?.name))
  return { x: x ?? (v.x ? '' : (guessX?.name ?? '')), y: y ?? (v.y ? '' : (guessY?.name ?? '')) }
}
export function chartSQL(sql: string, v: Viz, x: string, y: string) {
  const k = ident(x),
    val = ident(y)
  const fn = { none: '', sum: 'sum', min: 'min', max: 'max', avg: 'avg', count: 'count' }[v.agg]
  const order =
    v.order === 'asc'
      ? ' ORDER BY 1 ASC'
      : v.order === 'desc'
        ? ' ORDER BY 1 DESC'
        : v.order === 'value'
          ? ' ORDER BY 2 DESC'
          : fn
            ? ' ORDER BY 1 ASC'
            : ''
  return (
    'SELECT ' +
    k +
    ' AS x_axis, ' +
    (fn ? fn + '(' + val + ')' : val) +
    ' AS y_axis FROM (\n' +
    sql +
    '\n) AS result' +
    (fn ? ' GROUP BY 1' : '') +
    order
  )
}

// Prune columns only for simple bound queries. Stars, row aliases and nested
// field access keep the full row. Filter columns still belong to the inner scope.
export function sampleProjection(refs: string[] | undefined, cols: Column[]) {
  if (!refs) return '*'
  const set = new Set(refs)
  return (
    cols
      .filter((c) => set.has(identifierKey(c.name)))
      .map((c) => ident(c.name))
      .join(', ') || '1 AS __trama_row'
  )
}

// Projected column lineage is kept on the in-memory result only.
export function withOrigins(output: Column[], source: Column[], plan: Analysis['origins']) {
  if (!plan || (plan !== '*' && plan.length !== output.length)) return output
  const byName = new Map(source.map((c) => [identifierKey(c.name), c]))
  return output.map((col, i) => {
    const name = plan === '*' ? col.name : plan[i]
    const match = name !== undefined ? byName.get(identifierKey(name)) : undefined
    return match && match.type === col.type ? { ...col, origin: match.name } : col
  })
}
