import { useEffect, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import IngestDropzone from '../components/IngestDropzone'
import { db } from '../lib/db-client'
import { embedClient } from '../lib/embed-client'
import { searchWithMemory, invalidateEmbeddingCache, ONLINE_THRESHOLD } from '../lib/search'
import type { SearchResult } from '../types'
import ChatCards from '../components/ChatCards'
import { listSources } from '../lib/source-filter'
import { getExcludedSources, getMemoryMcpConfig, setExcludedSources } from '../lib/settings'
import SourceFilterBar from '../components/SourceFilterBar'
import { PageHeader } from '@/components/page-header'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'

interface Props {
  session: Session
}

export default function SearchView({ session }: Props) {
  const [chatCount, setChatCount] = useState<number | null>(null)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResult[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [memoryMcpError, setMemoryMcpError] = useState<string | null>(null)
  const [sources, setSources] = useState<string[]>([])
  const [excluded, setExcluded] = useState<Set<string>>(() => getExcludedSources())
  const memoryMcpEnabled = getMemoryMcpConfig() !== null
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Load the model now, so the first search does not wait for it.
  useEffect(() => embedClient.start(), [])

  useEffect(() => {
    db.getChatCount()
      .then(setChatCount)
      .catch(() => setChatCount(0))
    db.getSources()
      // agent-memory can return memories that were never synced locally, so offer
      // the memory toggle whenever it is configured.
      .then(found => setSources(listSources(found.map(source => ({ source })), memoryMcpEnabled ? ['memory'] : [])))
      .catch(() => setSources([]))
  }, [memoryMcpEnabled])

  const handleExcludedChange = (next: Set<string>) => {
    setExcluded(next)
    setExcludedSources(next)
  }

  const handleIngestComplete = ({ indexed }: { indexed: number; skipped: number }) => {
    setChatCount(prev => (prev ?? 0) + indexed)
    if (indexed > 0) invalidateEmbeddingCache()
  }

  useEffect(() => {
    if (!query.trim()) {
      setResults(null)
      setSearchError(null)
      setMemoryMcpError(null)
      return
    }
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(async () => {
      setSearching(true)
      setSearchError(null)
      try {
        const count = chatCount ?? 0
        const outcome = await searchWithMemory(query.trim(), session, count, { excludedSources: excluded })
        setResults(outcome.results)
        setMemoryMcpError(outcome.memoryMcpError)
      } catch (err) {
        setSearchError(err instanceof Error ? err.message : 'Search failed')
        setResults(null)
      } finally {
        setSearching(false)
      }
    }, 600)
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [query, session, chatCount, excluded])

  const count = chatCount ?? 0
  const isOnline = count >= ONLINE_THRESHOLD
  const hasQuery = query.trim().length > 0
  const hasResults = results !== null && results.length > 0

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader title="Search" description="Semantic search across your AI chats." />

      <div className="flex flex-col gap-4">
        {chatCount === null ? (
          <Skeleton className="h-12" />
        ) : (
          <div className="relative">
            <Input
              type="text"
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Search your conversations…"
              disabled={count === 0}
              className="pr-12 py-3.5 px-5 h-auto rounded-xl text-base"
            />
            {searching && (
              <div className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            )}
          </div>
        )}

        {count > 0 && !hasQuery && (
          <p className="text-muted-foreground/70 text-2xs text-center">
            {count} {count === 1 ? 'chat' : 'chats'} indexed
            {' · '}
            <span className={isOnline ? 'text-primary/80' : 'text-muted-foreground'}>
              {isOnline ? 'cloud search' : 'local search'}
            </span>
            {memoryMcpEnabled && !excluded.has('memory') && ' · + agent-memory'}
          </p>
        )}

        <SourceFilterBar
          sources={sources}
          excluded={excluded}
          onChange={handleExcludedChange}
          className="justify-center"
        />

        {memoryMcpError && (
          <p className="text-muted-foreground text-2xs text-center">
            agent-memory unavailable, showing knowledge results only ({memoryMcpError})
          </p>
        )}

        {searchError && (
          <p className="text-destructive text-2xs text-center">{searchError}</p>
        )}

        {hasQuery && !searching && results !== null && results.length === 0 && (
          <p className="text-muted-foreground text-sm text-center">No results for "{query}"</p>
        )}

        {hasResults && (
          <ChatCards
            heading="Results"
            chats={results.map((result) => ({
              id: result.id,
              title: result.title,
              source: result.source,
              date: result.date,
              similarity: result.similarity,
              detail: result.remoteOnly ? result.snippet : null,
              viaMemoryMcp: result.viaMemoryMcp,
              remoteOnly: result.remoteOnly,
            }))}
          />
        )}

        <IngestDropzone onComplete={handleIngestComplete} />
      </div>
    </div>
  )
}
