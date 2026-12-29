import type { BriefingSummary } from '../lib/briefings'
import { formatDay, formatWeekday } from '../lib/dates'
import { CardList, CardListGroup, CardListItem } from '@/components/ui/card-list'

interface DayListProps {
  days: BriefingSummary[]
  selected: string | null
  onSelect: (date: string) => void
}

export function DayList({ days, selected, onSelect }: DayListProps) {
  return (
    <nav aria-label="Last 14 days">
      <CardList>
        <CardListGroup heading="Last 14 days" count={days.length}>
          {days.map((day) => (
            <CardListItem
              key={day.date}
              active={day.date === selected}
              title={`${formatWeekday(day.date)} ${formatDay(day.date, false)}`}
              status={`${day.ops} ${day.ops === 1 ? 'item' : 'items'}`}
              render={<a href={`?date=${day.date}`} />}
              onClick={(event) => {
                event.preventDefault()
                onSelect(day.date)
              }}
            />
          ))}
        </CardListGroup>
      </CardList>
    </nav>
  )
}
