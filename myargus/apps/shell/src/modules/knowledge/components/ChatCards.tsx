import { CardList, CardListGroup, CardListItem } from '@/components/ui/card-list'
import { ModuleLink } from '../lib/module-base'
import { sourceColor, sourceLabel } from '../lib/source-styles'

export interface ChatCardData {
  id: string
  title: string
  source: string
  date: string | null | undefined
  /** 0 to 1; shown as a percentage. `null` is a agent-memory rank, shown as "ranked". Leave out to show nothing. */
  similarity?: number | null
  /** An excerpt or snippet for the second row; cut to one line, whole in the tooltip. */
  detail?: string | null
  viaMemoryMcp?: boolean
  /** A agent-memory hit with no local node yet has no chat page to link to. */
  remoteOnly?: boolean
}

interface ChatCardsProps {
  heading: React.ReactNode
  headingLevel?: 2 | 3 | 4
  chats: ChatCardData[]
  /** A dot drawn before the heading, the timeline's cluster colour. */
  color?: string | null
  /** Leave the source pill out when every card is the same source. */
  hideSource?: boolean
}

// Chats as a counted group of two-row cards: the title, then the source, an excerpt, the match
// score and the date. A card links to its chat page unless the chat has none yet.
export default function ChatCards({ heading, headingLevel = 2, chats, color = null, hideSource = false }: ChatCardsProps) {
  const headingNode = color ? (
    <span className="flex min-w-0 items-center gap-2">
      <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />
      <span className="min-w-0 truncate">{heading}</span>
    </span>
  ) : (
    heading
  )

  return (
    <CardList>
      <CardListGroup heading={headingNode} headingLevel={headingLevel} count={chats.length}>
        {chats.map((chat) => {
          const detail = [chat.viaMemoryMcp ? 'via agent-memory' : null, chat.detail].filter(Boolean).join(' · ')
          return (
            <CardListItem
              key={chat.id}
              title={chat.title}
              status={
                hideSource ? undefined : (
                  <span className={`rounded border px-1.5 py-0.5 text-2xs font-medium ${sourceColor(chat.source)}`}>{sourceLabel(chat.source)}</span>
                )
              }
              branch={detail ? <span title={detail}>{detail}</span> : undefined}
              check={chat.similarity === undefined ? undefined : chat.similarity === null ? 'ranked' : `${Math.round(chat.similarity * 100)}%`}
              time={chat.date ? chat.date.slice(0, 10) : undefined}
              className={chat.remoteOnly ? 'border-dashed border-border bg-card' : undefined}
              render={chat.remoteOnly ? undefined : <ModuleLink to={`/chat/${chat.id}`} />}
            />
          )
        })}
      </CardListGroup>
    </CardList>
  )
}
