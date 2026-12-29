import { CardList, CardListGroup, CardListItem } from '@/components/ui/card-list'
import { ModuleLink } from '../lib/module-base'
import { entityTypeStyle } from '../lib/entity-styles'

export interface EntityCardData {
  id: string
  label: string
  type: string
  aliases: string[]
  mentionCount: number
}

// Entities as a counted group of two-row cards: the label, then its type, its first aliases and
// how many chats mention it. Each card links to the entity page.
export default function EntityCards({ entities }: { entities: EntityCardData[] }) {
  return (
    <CardList>
      <CardListGroup heading="Entities" count={entities.length}>
        {entities.map((entity) => {
          const aliases = entity.aliases.slice(0, 2).join(', ')
          return (
            <CardListItem
              key={entity.id}
              title={entity.label}
              status={
                <span className={`rounded border px-1.5 py-0.5 text-2xs font-medium uppercase tracking-wide ${entityTypeStyle(entity.type)}`}>
                  {entity.type}
                </span>
              }
              branch={aliases ? <span title={entity.aliases.join(', ')}>{aliases}</span> : undefined}
              time={`${entity.mentionCount} ${entity.mentionCount === 1 ? 'chat' : 'chats'}`}
              render={<ModuleLink to={`/entity/${entity.id}`} />}
            />
          )
        })}
      </CardListGroup>
    </CardList>
  )
}
