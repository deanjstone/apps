import { useEffect, useState } from 'react'
import EntityCards from '../components/EntityCards'
import { getEntities, getChatEntities } from '../lib/idb'
import { UsersIcon } from 'lucide-react'
import { EmptyPage } from '@/components/empty-page'
import { PageHeader } from '@/components/page-header'
import { Skeleton } from '@/components/ui/skeleton'
import type { Entity } from '../types'
import { entityTypeStyle, ENTITY_TYPE_ORDER } from '../lib/entity-styles'
import { Input } from '@/components/ui/input'
import { Toggle } from '@/components/ui/toggle'

interface EntityWithCount extends Entity {
  mentionCount: number
}

export default function EntityIndexPage() {
  const [entities, setEntities] = useState<EntityWithCount[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('')
  const [typeFilter, setTypeFilter] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    async function load() {
      const [allEntities, chatEntityRecords] = await Promise.all([
        getEntities(),
        getChatEntities(),
      ])

      const countMap = new Map<string, number>()
      for (const record of chatEntityRecords) {
        for (const eid of record.entityIds) {
          countMap.set(eid, (countMap.get(eid) ?? 0) + 1)
        }
      }

      const withCounts: EntityWithCount[] = allEntities.map(e => ({
        ...e,
        mentionCount: countMap.get(e.id) ?? 0,
      }))

      withCounts.sort((a, b) => b.mentionCount - a.mentionCount || a.label.localeCompare(b.label))

      if (!cancelled) {
        setEntities(withCounts)
        setLoading(false)
      }
    }

    void load()
    return () => { cancelled = true }
  }, [])

  const allTypes = Array.from(new Set(entities.map(e => e.type)))
    .sort((a, b) => ENTITY_TYPE_ORDER.indexOf(a) - ENTITY_TYPE_ORDER.indexOf(b))

  const filtered = entities.filter(e => {
    if (typeFilter && e.type !== typeFilter) return false
    if (filter && !e.label.toLowerCase().includes(filter.toLowerCase())) return false
    return true
  })

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader title="Entities" description={loading ? undefined : `${entities.length} entities`} />

      {loading ? (
        <div className="space-y-1">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-12" />
          ))}
        </div>
      ) : entities.length === 0 ? (
        <EmptyPage
          icon={<UsersIcon />}
          title="No entities yet"
          description="Ingest some chats to populate the entity graph."
        />
      ) : (
        <>
          {/* Filters */}
          <div className="flex items-center gap-2 mb-5 flex-wrap">
            <Input
              type="text"
              value={filter}
              onChange={e => setFilter(e.target.value)}
              placeholder="filter by name…"
              className="flex-1 min-w-0"
            />
            <div className="flex gap-1.5 flex-wrap">
              {allTypes.map(t => {
                const s = entityTypeStyle(t)
                const active = typeFilter === t
                return (
                  <Toggle
                    key={t}
                    pressed={active}
                    onPressedChange={() => setTypeFilter(active ? null : t)}
                    className={`h-auto min-w-0 text-[10px] px-2 py-0.5 rounded border font-medium transition-all ${s} ${active ? 'ring-1 ring-foreground/30' : 'opacity-60 hover:opacity-100'}`}
                  >
                    {t}
                  </Toggle>
                )
              })}
            </div>
          </div>

          {filtered.length === 0 ? (
            <p className="text-muted-foreground text-sm text-center py-8">No entities match this filter.</p>
          ) : (
            <EntityCards entities={filtered} />
          )}
        </>
      )}
    </div>
  )
}
