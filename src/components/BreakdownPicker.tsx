import { useMemo, useState } from 'react'
import { ChevronRight, Clock3, Calendar, ChartColumn, Search } from 'lucide-react'
import type { Column } from '../model'
import { breakdowns, breakdownLabel, byColumn, normalized, type Breakdown } from '../lib/analysis'
import { read, confirmAction, editDraft, editTab, findCard, type Editor } from '../workspace'
import { Pop, Item } from './UI'

export function BreakdownPicker({ cols, editor: e }: { cols: Column[]; editor: Editor }) {
  const { filters } = e.draft.settings
  const options = useMemo(() => breakdowns(cols, filters), [cols, filters])
  const [query, search] = useState('')
  const [size, limit] = useState(40)
  const term = normalized(query.trim())
  const filtered = term ? options.filter((c) => normalized(breakdownLabel(c)).includes(term)) : options
  const choose = (choice: Breakdown) => {
    const patch = byColumn(choice, filters)
    if (patch.viz.kind === 'line') {
      const { links, cards } = read().doc
      const siblings = new Set(links.filter((l) => l.from === e.parent).map((l) => l.to))
      const used = new Set(
        cards.flatMap((c) =>
          c.type === 'query' && c.viz.kind === 'line' && (siblings.has(c.id) || c.viz.x === patch.viz.x)
            ? [c.viz.color]
            : [],
        ),
      )
      patch.viz.color =
        (['coral', 'teal', 'violet', 'blue', 'amber'] as const).find((c) => !used.has(c)) ?? 'coral'
    }
    const apply = () => {
      editDraft(patch)
      editTab('sql')
    }
    const original = findCard(e.parent)
    if (
      original?.type === 'query' &&
      (e.draft.sql !== original.sql ||
        e.draft.question ||
        e.draft.title !== ('Detail · ' + original.title).slice(0, 500) ||
        e.draft.viz !== original.viz)
    ) {
      confirmAction(
        'Replace this draft with a row count?',
        'This will replace the SQL, title, question and chart in your draft. Filters and sampling settings will stay the same.',
        'Use row count',
        apply,
      )
    } else apply()
  }
  if (!options.length) return null
  const first = options[0]
  const Icon = first.unit === 'hour' ? Clock3 : first.unit !== 'value' ? Calendar : ChartColumn
  return (
    <section className="breakdowns">
      <h3>Break down by</h3>
      <div className="breakdown-actions">
        <button className="btn outline" onClick={() => choose(first)} title={breakdownLabel(first)}>
          <Icon size={16} />
          <span>{breakdownLabel(first)}</span>
          <ChevronRight size={14} />
        </button>
        {options.length > 1 && (
          <Pop
            cls="btn outline"
            width={292}
            align="right"
            label="Another column"
            trigger={
              <>
                Another column
                <ChevronRight size={14} />
              </>
            }
          >
            {(close) => (
              <>
                <div className="breakdown-search">
                  <label className="search">
                    <Search size={15} />
                    <input
                      type="search"
                      value={query}
                      data-autofocus
                      aria-label="Find a breakdown"
                      placeholder="Search columns"
                      onChange={(ev) => {
                        search(ev.target.value)
                        limit(40)
                      }}
                    />
                  </label>
                </div>
                {filtered.slice(0, size).map((opt, i) => (
                  <Item
                    key={i}
                    title={breakdownLabel(opt)}
                    icon={opt.unit === 'hour' ? Clock3 : opt.unit !== 'value' ? Calendar : ChartColumn}
                    onClick={() => {
                      close()
                      search('')
                      choose(opt)
                    }}
                  >
                    {breakdownLabel(opt)}
                  </Item>
                ))}
                {filtered.length > size && <Item onClick={() => limit(size + 40)}>Show more</Item>}
                {!filtered.length && <p className="muted-para">No matches.</p>}
              </>
            )}
          </Pop>
        )}
      </div>
      <p className="hint">
        {/\b(?:where|having|qualify|limit|join|union)\b/i.test(e.draft.sql)
          ? 'This replaces the draft SQL with a row count and keeps the input filters. Check any conditions written in the original SQL.'
          : 'Start with an editable row count. Skip this step to keep the original query.'}
      </p>
    </section>
  )
}
