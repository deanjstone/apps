import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { CardListItem } from '@/components/ui/card-list'
import type { Row } from '../lib/sections'
import { takeVisible, type Group } from '../lib/triage'

// Rows in groups, at most five visible in each with a "Show N more" for the rest. A linked row is
// a link over the whole card; the title is cut to one line and whole in the tooltip so a long
// file name can never widen the page. A group's heading shows only when there is more than one.

export function GroupedRows({ groups, headingLevel = 3 }: { groups: Group<Row>[]; headingLevel?: 3 | 4 }) {
  const labelled = groups.length > 1
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {groups.map((group) => (
        <RowGroup key={group.label} group={group} labelled={labelled} headingLevel={headingLevel} />
      ))}
    </div>
  )
}

function RowGroup({ group, labelled, headingLevel }: { group: Group<Row>; labelled: boolean; headingLevel: 3 | 4 }) {
  const [expanded, setExpanded] = useState(false)
  const { visible, hidden } = takeVisible(group.items, expanded)
  const Heading = `h${headingLevel}` as const
  const total = group.items.reduce((sum, row) => sum + row.count, 0)

  return (
    <section className="flex min-w-0 flex-col gap-2" aria-label={labelled ? group.label : undefined}>
      {labelled && (
        <Heading className="flex items-baseline gap-2 px-1 text-sm font-medium">
          <span className="min-w-0 truncate">{group.label}</span>
          <span className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums">{total}</span>
        </Heading>
      )}
      <ul role="list" className="m-0 flex min-w-0 list-none flex-col gap-2 p-0">
        {visible.map((row) => (
          <CardListItem
            key={row.key}
            title={row.title}
            status={row.count > 1 ? `×${row.count}` : undefined}
            branch={row.detail ? <span title={row.detail}>{row.detail}</span> : undefined}
            render={row.href ? <a href={row.href} /> : undefined}
          />
        ))}
      </ul>
      {hidden > 0 && (
        <Button type="button" variant="outline" className="min-h-11 w-full" onClick={() => setExpanded(true)}>
          Show {hidden} more
        </Button>
      )}
      {expanded && group.items.length > 5 && (
        <Button type="button" variant="ghost" className="min-h-11 w-full" onClick={() => setExpanded(false)}>
          Show fewer
        </Button>
      )}
    </section>
  )
}
