import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { db } from '../lib/db-client'
import { getEntities, getChatEntities } from '../lib/idb'
import type { Entity, ChatNode, Chunk } from '../types'
import { entityTypeStyle } from '../lib/entity-styles'
import ChatCards from '../components/ChatCards'
import { UserRoundXIcon } from 'lucide-react'
import { EmptyPage } from '@/components/empty-page'
import { PageHeader } from '@/components/page-header'
import { Spinner } from '@/components/ui/spinner'

function excerptFromChunks(chunks: Chunk[], label: string): string {
  const lower = label.toLowerCase()
  for (const chunk of chunks) {
    const idx = chunk.text.toLowerCase().indexOf(lower)
    if (idx === -1) continue
    const start = Math.max(0, idx - 80)
    const end = Math.min(chunk.text.length, idx + label.length + 80)
    let excerpt = chunk.text.slice(start, end).trim()
    if (start > 0) excerpt = '…' + excerpt
    if (end < chunk.text.length) excerpt = excerpt + '…'
    return excerpt
  }
  const first = chunks[0]?.text ?? ''
  return first.length > 180 ? first.slice(0, 180) + '…' : first
}

interface ChatMention {
  chat: ChatNode
  excerpt: string
}

export default function EntityPage() {
  const { id } = useParams<{ id: string }>()
  const [entity, setEntity] = useState<Entity | null | 'not-found'>(null)
  const [mentions, setMentions] = useState<ChatMention[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!id) return
    let cancelled = false

    async function load() {
      setLoading(true)
      setError(null)
      try {
        const [allEntities, chatEntityRecords] = await Promise.all([
          getEntities(),
          getChatEntities(),
        ])

        const found = allEntities.find(e => e.id === id)
        if (!found) {
          if (!cancelled) { setEntity('not-found'); setLoading(false) }
          return
        }

        const chatIds = chatEntityRecords
          .filter(r => r.entityIds.includes(id!))
          .map(r => r.chatId)

        const chats = await db.getChatsById(chatIds)

        const mentionsList: ChatMention[] = await Promise.all(
          chats.map(async (chat) => {
            const chunks = await db.getChatChunks(chat.id)
            const excerpt = excerptFromChunks(chunks, found.label)
            return { chat, excerpt }
          })
        )

        mentionsList.sort((a, b) => (b.chat.date ?? '').localeCompare(a.chat.date ?? ''))

        if (!cancelled) {
          setEntity(found)
          setMentions(mentionsList)
          setLoading(false)
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load entity')
          setLoading(false)
        }
      }
    }

    void load()
    return () => { cancelled = true }
  }, [id])

  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Spinner className="size-5 text-primary" />
      </div>
    )
  }

  if (error || entity === 'not-found') {
    return <EmptyPage icon={<UserRoundXIcon />} title={error ?? 'Entity not found.'} />
  }

  if (!entity) return null

  const style = entityTypeStyle(entity.type)

  return (
    <div className="mx-auto w-full max-w-[42rem]">
      <div className="mb-6 flex flex-col gap-3">
        <span className={`self-start text-[10px] px-2 py-0.5 rounded border font-medium ${style}`}>
          <span className="opacity-50 uppercase tracking-wide text-[8px] mr-1">{entity.type}</span>
          {entity.label}
        </span>
        <PageHeader
          title={entity.label}
          description={
            <>
              {entity.aliases.length > 0 && <>also: {entity.aliases.join(', ')}<br /></>}
              {mentions.length} {mentions.length === 1 ? 'mention' : 'mentions'}
            </>
          }
        />
      </div>

      <div className="border-t border-border mb-6" />

      {mentions.length === 0 ? (
        <p className="text-muted-foreground text-sm">No chats mention this entity yet.</p>
      ) : (
        <ChatCards
          heading="Mentions"
          chats={mentions.map(({ chat, excerpt }) => ({ id: chat.id, title: chat.title, source: chat.source, date: chat.date, detail: excerpt }))}
        />
      )}
    </div>
  )
}
