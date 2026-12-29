import { useEffect, useState, type MouseEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { BookOpenIcon, PlusIcon, SearchXIcon } from 'lucide-react'
import { useArticles, type LibraryFilter } from '../hooks/useArticles'
import { useLabels } from '../hooks/useLabels'
import { useOnlineStatus } from '../hooks/useOnlineStatus'
import { searchArticles } from '../lib/search'
import { routerPathFor } from '../lib/reader-nav'
import ArticleCard from '../components/ArticleCard'
import SaveUrlDialog from '../components/SaveUrlDialog'
import { ArticleCardSkeleton } from '../components/Skeleton'
import ReaderShell from '../components/ReaderShell'
import { Button } from '@/components/ui/button'
import { EmptyPage } from '@/components/empty-page'
import { FilterRow } from '@/components/filter-row'
import { CardList, CardListGroup } from '@/components/card-list'
import { PageHeader } from '@/components/page-header'
import type { Session } from '@supabase/supabase-js'
import type { Article } from '../hooks/useArticles'

const FILTERS: { key: LibraryFilter; label: string }[] = [
  { key: 'unread', label: 'Unread' },
  { key: 'read', label: 'Read' },
  { key: 'favorites', label: 'Favorites' },
  { key: 'archived', label: 'Archive' },
]

interface Props {
  session: Session
}

export default function LibraryView({ session }: Props) {
  const navigate = useNavigate()
  const [filter, setFilter] = useState<LibraryFilter>('unread')
  const [selectedLabelId, setSelectedLabelId] = useState<string | null>(null)
  const [showSave, setShowSave] = useState(false)
  const [search, setSearch] = useState('')
  const [searchResults, setSearchResults] = useState<Article[] | null>(null)
  const [searchError, setSearchError] = useState<string | null>(null)

  const online = useOnlineStatus()
  const { labels } = useLabels()
  const { articles, loading, error, rememberSavedArticle, archiveArticle, toggleFavorite } = useArticles(
    filter,
    selectedLabelId,
  )
  const selectedLabel = labels.find((l) => l.id === selectedLabelId) ?? null

  useEffect(() => {
    if (!search.trim()) {
      setSearchResults(null)
      setSearchError(null)
      return
    }
    const query = search
    const timer = setTimeout(() => {
      void searchArticles(query)
        .then((results) => {
          setSearchResults(results)
          setSearchError(null)
        })
        .catch((err: unknown) => {
          setSearchError(err instanceof Error ? err.message : 'Search failed')
        })
    }, 300)
    return () => clearTimeout(timer)
  }, [search])

  // SwipeActions captures the pointer on press, so a mouse click lands on its wrapper rather
  // than the title link inside the card; a touch tap still lands on the link. Open the card's
  // article from the wrapper click too, so desktop and mouse keep working.
  function handleCardListClick(event: MouseEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement | null
    if (!target || target.closest('a, button')) return
    const entry = target.closest<HTMLElement>('[data-slot="card-list-entry"]')
    const link = entry?.querySelector<HTMLAnchorElement>('a[href]')
    const href = link?.getAttribute('href')
    if (href) void navigate(routerPathFor(href) ?? href)
  }

  const displayed = searchResults ?? articles
  const searching = searchResults !== null

  const saveButton = (
    <Button
      size="icon"
      aria-label="Save article"
      disabled={!online}
      onClick={() => setShowSave(true)}
      className="size-14 rounded-full"
    >
      <PlusIcon aria-hidden="true" />
    </Button>
  )

  return (
    <ReaderShell primaryAction={saveButton} primaryActionRound primaryActionLabel="Save article">
      <div className="flex flex-col gap-4">
        <PageHeader title="Library" hideOnPhone />

        <FilterRow
          filters={FILTERS.map(({ key, label }) => ({ value: key, label }))}
          value={filter}
          onValueChange={(next) => setFilter(next as LibraryFilter)}
          search={search}
          onSearchChange={setSearch}
          labels={{
            search: 'Search saved articles',
            closeSearch: 'Close search',
            filters: 'Filter articles',
          }}
        />

        {/* Filters only apply to the library, not to search results */}
        {!searching && labels.length > 0 && (
          <div role="group" aria-label="Filter by label" className="-mx-4 flex gap-1.5 overflow-x-auto px-4">
            {labels.map((label) => {
              const active = selectedLabelId === label.id
              return (
                <Button
                  key={label.id}
                  variant={active ? 'default' : 'outline'}
                  size="sm"
                  aria-pressed={active}
                  onClick={() => setSelectedLabelId((prev) => (prev === label.id ? null : label.id))}
                  className="min-h-9 shrink-0 gap-1.5 rounded-full px-3"
                >
                  <span
                    aria-hidden="true"
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: label.color }}
                  />
                  {label.name}
                </Button>
              )
            })}
          </div>
        )}

        {(error || searchError) && (
          <p role="alert" className="text-sm text-destructive">{error ?? searchError}</p>
        )}

        {loading && !searching ? (
          <div role="status" aria-label="Loading articles" className="grid gap-3 sm:grid-cols-2">
            {Array.from({ length: 6 }).map((_, i) => <ArticleCardSkeleton key={i} />)}
          </div>
        ) : displayed.length === 0 ? (
          <EmptyPage
            icon={searching ? <SearchXIcon /> : <BookOpenIcon />}
            title={
              searching
                ? 'No results found'
                : selectedLabel
                  ? `No articles labelled ${selectedLabel.name}`
                  : filter === 'unread'
                    ? 'Nothing to read'
                    : 'Nothing here'
            }
            description={
              searching
                ? 'Try different words, or clear the search to see your library.'
                : selectedLabel
                  ? 'Clear the label filter or add this label to an article.'
                  : filter === 'unread'
                    ? 'Articles you save show up here until you have read them.'
                    : undefined
            }
            action={
              searching ? (
                <Button variant="outline" onClick={() => setSearch('')}>Clear search</Button>
              ) : selectedLabel ? (
                <Button variant="outline" onClick={() => setSelectedLabelId(null)}>Clear label filter</Button>
              ) : filter === 'unread' && online ? (
                <Button onClick={() => setShowSave(true)}>Save your first article</Button>
              ) : undefined
            }
          />
        ) : (
          <CardList onClick={handleCardListClick}>
            <CardListGroup
              heading={
                searching
                  ? 'Search results'
                  : selectedLabel
                    ? `${FILTERS.find(f => f.key === filter)?.label} · ${selectedLabel.name}`
                    : FILTERS.find(f => f.key === filter)?.label
              }
              count={displayed.length}
            >
              {displayed.map(article => (
                <ArticleCard
                  key={article.id}
                  article={article}
                  onArchive={archiveArticle}
                  onToggleFavorite={toggleFavorite}
                  readOnly={!online}
                />
              ))}
            </CardListGroup>
          </CardList>
        )}
      </div>

      {showSave && (
        <SaveUrlDialog
          token={session.access_token}
          onSaved={rememberSavedArticle}
          onClose={() => setShowSave(false)}
        />
      )}
    </ReaderShell>
  )
}
