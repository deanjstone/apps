import { useEffect, useState } from 'react'
import { getGraphEdgesForChat } from '../lib/idb'
import { db } from '../lib/db-client'
import type { ChatNode } from '../types'
import ChatCards from './ChatCards'

interface RelatedChat extends ChatNode {
  similarity: number
}

interface Props {
  chatId: string
}

export default function RelatedPanel({ chatId }: Props) {
  const [related, setRelated] = useState<RelatedChat[] | null>(null)

  useEffect(() => {
    let cancelled = false
    async function load() {
      const edges = await getGraphEdgesForChat(chatId)
      const similar = edges
        .filter(e => e.edgeType === 'similar')
        .sort((a, b) => b.weight - a.weight)
        .slice(0, 10)

      if (similar.length === 0) {
        if (!cancelled) setRelated([])
        return
      }

      const chats = await db.getChatsById(similar.map(e => e.toId))
      const byId = new Map(chats.map(c => [c.id, c]))
      const results: RelatedChat[] = similar
        .filter(e => byId.has(e.toId))
        .map(e => ({ ...byId.get(e.toId)!, similarity: e.weight }))

      if (!cancelled) setRelated(results)
    }
    load().catch(() => { if (!cancelled) setRelated([]) })
    return () => { cancelled = true }
  }, [chatId])

  if (related === null) {
    return <div className="text-muted-foreground text-2xs animate-pulse">Loading related…</div>
  }
  if (related.length === 0) return null

  return (
    <div className="mt-2">
      <ChatCards
        heading="Related conversations"
        headingLevel={3}
        chats={related.map((chat) => ({ id: chat.id, title: chat.title, source: chat.source, date: chat.date, similarity: chat.similarity }))}
      />
    </div>
  )
}
