import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { db } from '../lib/db-client'
import { getChatEntityIds, getEntitiesByIds } from '../lib/idb'
import EntityBadge from '../components/EntityBadge'
import RelatedPanel from '../components/RelatedPanel'
import { MessageSquareOffIcon } from 'lucide-react'
import { EmptyPage } from '@/components/empty-page'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import type { ChatNode, Chunk, Entity } from '../types'
import { sourceColor, sourceLabel } from '../lib/source-styles'

function parseChunkText(text: string): Array<{ role: 'human' | 'assistant'; content: string }> {
  const result: Array<{ role: 'human' | 'assistant'; content: string }> = []
  const parts = text.split(/\n\n(?=Human: |Assistant: )/)
  for (const part of parts) {
    if (part.startsWith('Human: ')) {
      result.push({ role: 'human', content: part.slice(7) })
    } else if (part.startsWith('Assistant: ')) {
      result.push({ role: 'assistant', content: part.slice(11) })
    }
  }
  return result
}

export default function ChatDetail() {
  const { id } = useParams<{ id: string }>()
  const [chat, setChat] = useState<ChatNode | null | 'not-found'>(null)
  const [chunks, setChunks] = useState<Chunk[]>([])
  const [entities, setEntities] = useState<Entity[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!id) return
    let cancelled = false

    async function load() {
      setLoading(true)
      setError(null)
      try {
        const [chatData, chunksData, entityIds] = await Promise.all([
          db.getChatById(id!),
          db.getChatChunks(id!),
          getChatEntityIds(id!),
        ])
        const entityData = await getEntitiesByIds(entityIds)
        if (!cancelled) {
          setChat(chatData ?? 'not-found')
          setChunks(chunksData)
          setEntities(entityData)
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load chat')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void load()
    return () => { cancelled = true }
  }, [id])

  if (loading) {
    return (
      <div className="mx-auto flex w-full max-w-[42rem] flex-col gap-4">
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-7 w-3/4" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="mb-4 h-4 w-2/3" />
        <div className="space-y-3">
          {[80, 60, 90, 55].map((w, i) => (
            <Skeleton key={i} className="h-20" style={{ width: `${w}%` }} />
          ))}
        </div>
      </div>
    )
  }

  if (error || chat === 'not-found') {
    return <EmptyPage icon={<MessageSquareOffIcon />} title={error ?? 'Chat not found.'} />
  }

  if (!chat) return null

  const tags: string[] = chat.tags ?? []
  // A memory chunk is the raw memory content, with no Human:/Assistant: prefix (memory-indexer.ts).
  const memoryBody = chat.source === 'memory' ? chunks.map(c => c.text).join('\n\n') : ''
  const messages = chat.source === 'memory' ? [] : chunks.flatMap(c => parseChunkText(c.text))

  return (
    <div className="mx-auto w-full max-w-[42rem]">
      <div className="mb-6 flex flex-col gap-3">
        <PageHeader title={chat.title} description={chat.summary || undefined} />
        <div className="flex items-center gap-2">
          <span className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${sourceColor(chat.source)}`}>
            {sourceLabel(chat.source)}
          </span>
          <span className="text-2xs text-muted-foreground">{chat.date?.slice(0, 10)}</span>
        </div>
        {tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {tags.map(tag => (
              <Badge key={tag} variant="outline" className="text-[11px] bg-muted text-muted-foreground border-border">
                {tag}
              </Badge>
            ))}
          </div>
        )}
        {entities.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {entities.map(entity => (
              <EntityBadge key={entity.id} entity={entity} />
            ))}
          </div>
        )}
      </div>

      <div className="border-t border-border mb-6" />

      {memoryBody ? (
        <div className="border border-border rounded-xl px-5 py-4 mb-10">
          <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap">{memoryBody}</p>
        </div>
      ) : messages.length > 0 ? (
        <div className="space-y-3 mb-10">
          {messages.map((msg, i) => (
            <div
              key={i}
              className={
                msg.role === 'human'
                  ? 'bg-card border border-border rounded-xl px-5 py-4'
                  : 'border border-border rounded-xl px-5 py-4'
              }
            >
              <p className={`text-[10px] font-medium uppercase tracking-widest mb-2 ${msg.role === 'human' ? 'text-muted-foreground' : 'text-primary'}`}>
                {msg.role === 'human' ? 'You' : 'Assistant'}
              </p>
              <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap">{msg.content}</p>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-muted-foreground text-sm mb-10">No conversation content indexed.</p>
      )}

      {id && <RelatedPanel chatId={id} />}
    </div>
  )
}
