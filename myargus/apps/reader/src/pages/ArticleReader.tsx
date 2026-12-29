import { useEffect, useState, useRef, useCallback, useMemo, type CSSProperties } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ExternalLinkIcon, FileQuestionIcon, HighlighterIcon, MessageSquarePlusIcon, StarIcon, XIcon } from 'lucide-react'
import { cn } from 'cn'
import ReaderShell from '../components/ReaderShell'
import { Button, buttonVariants } from '@/components/ui/button'
import { EmptyPage } from '@/components/empty-page'
import { PageHeader } from '@/components/page-header'
import { supabase } from '../lib/supabase'
import { getCachedArticle, cacheArticle } from '../lib/idb'
import { sanitiseArticleHtml } from '../lib/sanitise-article'
import { applyHighlightsToHtml, getSelectionAnchor, type TextSelectionAnchor } from '../lib/highlights'
import { scrollPercentForPosition, targetScrollYForProgress } from '../lib/reading-progress'
import { LINE_SPACING_VALUES, TEXT_SIZE_FONT_SIZES } from '../lib/reading-view'
import { useReadingProgress } from '../hooks/useReadingProgress'
import { useReadingViewSettings } from '../hooks/use-reading-view-settings'
import { useHighlights } from '../hooks/useHighlights'
import { useLabels } from '../hooks/useLabels'
import { useOnlineStatus } from '../hooks/useOnlineStatus'
import ReadingSettingsPanel from '../components/ReadingSettingsPanel'
import HighlightsSheet from '../components/HighlightsSheet'
import ArticleLabelsSheet from '../components/ArticleLabelsSheet'
import LabelBadge from '../components/LabelBadge'
import { ArticleReaderSkeleton } from '../components/Skeleton'
import { ReadingCard } from '@/components/ui/reading-card'
import type { Session } from '@supabase/supabase-js'

interface ArticleDetail {
  id: string
  url: string
  title: string | null
  author: string | null
  published_at: string | null
  reading_time_mins: number | null
  content_html: string
  is_favorite: boolean
  is_archived: boolean
  site_name: string | null
  reading_progress: number | null
  read_at: string | null
}

interface Props {
  session: Session
}

export default function ArticleReader({ session }: Props) {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [article, setArticle] = useState<ArticleDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const selectionBarRef = useRef<HTMLDivElement>(null)
  const restoredForRef = useRef<string | null>(null)
  const applyingRestoreRef = useRef(false)
  const online = useOnlineStatus()
  const { updateProgress } = useReadingProgress(id ?? '')
  const { settings: readingSettings, updateSettings } = useReadingViewSettings()
  const { highlights, createHighlight, updateHighlightNote, deleteHighlight } = useHighlights(id, session.user.id)
  const { labels, createLabel, getArticleLabels, setArticleLabels } = useLabels()
  const [articleLabelIds, setArticleLabelIds] = useState<string[]>([])
  const [pendingSelection, setPendingSelection] = useState<TextSelectionAnchor | null>(null)
  const [highlightsOpen, setHighlightsOpen] = useState(false)
  const [editingHighlightId, setEditingHighlightId] = useState<string | null>(null)
  const [highlightError, setHighlightError] = useState<string | null>(null)
  const [labelError, setLabelError] = useState<string | null>(null)

  useEffect(() => {
    if (!id) return
    void loadArticle(id)
  }, [id])

  useEffect(() => {
    if (!id) return
    let active = true
    void getArticleLabels(id).then((ids) => {
      if (active) setArticleLabelIds(ids)
    })
    return () => {
      active = false
    }
  }, [id, getArticleLabels])

  const syncSelection = useCallback(() => {
    if (!online) return
    const el = contentRef.current
    if (!el) return
    const anchor = getSelectionAnchor(el, window.getSelection())
    if (anchor) {
      setPendingSelection(anchor)
    }
  }, [online])

  useEffect(() => {
    function handlePointerDown(e: Event) {
      const target = e.target as Node | null
      if (selectionBarRef.current && target && selectionBarRef.current.contains(target)) {
        return
      }
      setPendingSelection(null)
    }
    document.addEventListener('pointerdown', handlePointerDown, true)
    document.addEventListener('selectionchange', syncSelection)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true)
      document.removeEventListener('selectionchange', syncSelection)
    }
  }, [syncSelection])

  async function loadFromCache(articleId: string): Promise<boolean> {
    const cached = await getCachedArticle(articleId)
    if (!cached) return false
    setArticle({
      id: articleId,
      url: cached.url,
      title: cached.title,
      author: cached.author ?? null,
      published_at: cached.published_at ?? null,
      reading_time_mins: cached.reading_time_mins ?? null,
      content_html: cached.content_html,
      is_favorite: cached.is_favorite ?? false,
      is_archived: cached.is_archived ?? false,
      site_name: cached.site_name ?? null,
      reading_progress: cached.reading_progress ?? null,
      read_at: cached.read_at ?? null,
    })
    return true
  }

  async function loadArticle(articleId: string) {
    setLoading(true)
    setError(null)

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      if (!(await loadFromCache(articleId))) {
        setError('Article not found')
      }
      setLoading(false)
      return
    }

    try {
      const { data, error: fetchError } = await supabase
        .schema('reader')
        .from('articles')
        .select('id, url, title, author, published_at, reading_time_mins, content_html, is_favorite, is_archived, site_name, reading_progress, read_at')
        .eq('id', articleId)
        .single()

      if (fetchError || !data) {
        if (!(await loadFromCache(articleId))) {
          setError('Article not found')
        }
      } else {
        const a = data as ArticleDetail
        setArticle(a)
        if (a.content_html) {
          await cacheArticle({
            supabase_id: a.id,
            url: a.url,
            title: a.title,
            content_html: a.content_html,
            saved_at: new Date().toISOString(),
            author: a.author,
            published_at: a.published_at,
            reading_time_mins: a.reading_time_mins,
            site_name: a.site_name,
            reading_progress: a.reading_progress,
            is_favorite: a.is_favorite,
            is_archived: a.is_archived,
            read_at: a.read_at,
          })
        }
      }
    } catch {
      if (!(await loadFromCache(articleId))) {
        setError('Article not found')
      }
    }

    setLoading(false)
  }

  const handleScroll = useCallback(() => {
    // While the restore scroll is being applied, scroll events report the
    // stale position the browser opened at: saving one would overwrite the
    // saved position this open is about to restore.
    if (applyingRestoreRef.current) return
    const el = contentRef.current
    if (!el) return
    updateProgress(
      scrollPercentForPosition({
        scrollY: window.scrollY,
        scrollHeight: el.scrollHeight,
        innerHeight: window.innerHeight,
        offsetTop: el.offsetTop,
      }),
    )
  }, [updateProgress])

  useEffect(() => {
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [handleScroll])

  // Reopen where the reader stopped. A finished or unstarted article restores
  // to the top (0). Runs once per article, after its body is in the layout, and
  // suppresses saving until the frame after the jump so the jump's own scroll
  // events cannot overwrite the saved position.
  useEffect(() => {
    if (!article || !id || restoredForRef.current === id) return
    const el = contentRef.current
    if (!el) return
    restoredForRef.current = id
    const top = targetScrollYForProgress(article.reading_progress, {
      scrollHeight: el.scrollHeight,
      innerHeight: window.innerHeight,
      offsetTop: el.offsetTop,
    })
    applyingRestoreRef.current = true
    window.scrollTo({ top, behavior: 'instant' as ScrollBehavior })
    requestAnimationFrame(() => {
      applyingRestoreRef.current = false
    })
  }, [article, id])

  async function toggleFavorite() {
    if (!article || !online) return
    const next = !article.is_favorite
    setArticle(prev => prev ? { ...prev, is_favorite: next } : prev)
    await supabase.schema('reader').from('articles').update({ is_favorite: next }).eq('id', article.id)
  }

  async function handleToggleArticleLabel(labelId: string) {
    if (!article || !online) return
    const nextIds = articleLabelIds.includes(labelId)
      ? articleLabelIds.filter((existing) => existing !== labelId)
      : [...articleLabelIds, labelId]
    const previousIds = articleLabelIds
    setArticleLabelIds(nextIds)
    setLabelError(null)
    try {
      await setArticleLabels(article.id, nextIds)
    } catch (err) {
      setArticleLabelIds(previousIds)
      setLabelError(err instanceof Error ? err.message : 'Failed to save labels')
    }
  }

  async function handleCreateHighlight(openNoteEditor: boolean) {
    if (!pendingSelection || !online) return
    setHighlightError(null)
    try {
      const created = await createHighlight(pendingSelection)
      window.getSelection()?.removeAllRanges()
      setPendingSelection(null)
      if (openNoteEditor) {
        setEditingHighlightId(created.id)
        setHighlightsOpen(true)
      }
    } catch (err) {
      setHighlightError(err instanceof Error ? err.message : 'Failed to save highlight')
    }
  }

  function handleContentClick(e: React.MouseEvent<HTMLDivElement>) {
    const sel = window.getSelection()
    if (sel && !sel.isCollapsed) return
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('mark[data-highlight-id]')
    const highlightId = target?.getAttribute('data-highlight-id')
    if (!highlightId) return
    setEditingHighlightId(highlightId)
    setHighlightsOpen(true)
  }

  function handleContentKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'Enter' && e.key !== ' ') return
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('mark[data-highlight-id]')
    const highlightId = target?.getAttribute('data-highlight-id')
    if (!highlightId) return
    e.preventDefault()
    setEditingHighlightId(highlightId)
    setHighlightsOpen(true)
  }

  function handleContentError(e: React.SyntheticEvent<HTMLDivElement>) {
    // Missing images offline (or broken remote URLs) hide cleanly without
    // inserting text nodes that would shift highlight character offsets.
    if (e.target instanceof HTMLImageElement) {
      e.target.dataset.imageError = 'true'
    }
  }

  const sanitised = useMemo(() => (article ? sanitiseArticleHtml(article.content_html) : ''), [article])
  const renderedHtml = useMemo(() => applyHighlightsToHtml(sanitised, highlights), [sanitised, highlights])
  // One object per body, not per render: a selectionchange re-render must not
  // hand React a new innerHTML value, or it rewrites the text nodes and drops
  // the live selection (the iPhone handles then collapse to one word).
  const articleBodyHtml = useMemo(() => ({ __html: renderedHtml }), [renderedHtml])
  const assignedLabels = useMemo(
    () => labels.filter((label) => articleLabelIds.includes(label.id)),
    [labels, articleLabelIds],
  )

  if (loading) {
    return (
      <ReaderShell focus>
        <ArticleReaderSkeleton />
      </ReaderShell>
    )
  }
  if (error || !article) {
    return (
      <ReaderShell focus>
        <EmptyPage
          icon={<FileQuestionIcon />}
          title={error ?? 'Article not found'}
          description="It may have been deleted, or it was never saved to this device."
          action={<Button onClick={() => navigate('/')}>Go to library</Button>}
        />
      </ReaderShell>
    )
  }

  const byline = [
    article.author,
    article.site_name,
    article.published_at ? new Date(article.published_at).toLocaleDateString() : null,
    article.reading_time_mins ? `${article.reading_time_mins} min read` : null,
  ].filter(Boolean)

  return (
    <ReaderShell focus>
      <article className="mx-auto flex w-full max-w-2xl flex-col gap-6 py-2">
        <PageHeader
          title={article.title ?? 'Untitled'}
          description={
            byline.length > 0 ? (
              <span className="flex flex-wrap gap-x-3 gap-y-1">
                {byline.map((part) => (
                  <span key={part}>{part}</span>
                ))}
              </span>
            ) : undefined
          }
        />

        <div className="flex items-center gap-1" data-slot="article-actions">
          <Button
            variant="ghost"
            size="icon"
            disabled={!online}
            aria-label={article.is_favorite ? 'Remove from favorites' : 'Add to favorites'}
            aria-pressed={article.is_favorite}
            onClick={toggleFavorite}
            className={cn('size-11', article.is_favorite ? 'text-warning hover:text-warning' : 'text-muted-foreground hover:text-warning')}
          >
            <StarIcon className={article.is_favorite ? 'fill-current' : undefined} />
          </Button>
          <a
            href={article.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open original"
            className={cn(buttonVariants({ variant: 'ghost', size: 'icon' }), 'size-11 text-muted-foreground')}
          >
            <ExternalLinkIcon aria-hidden="true" />
          </a>
          <Button
            variant="ghost"
            size="icon"
            aria-label={highlights.length > 0 ? `Highlights (${highlights.length})` : 'Highlights'}
            onClick={() => {
              setEditingHighlightId(null)
              setHighlightsOpen(true)
            }}
            className={cn('relative size-11', highlights.length > 0 ? 'text-primary' : 'text-muted-foreground')}
          >
            <HighlighterIcon aria-hidden="true" />
            {highlights.length > 0 && (
              <span
                aria-hidden="true"
                className="absolute top-1.5 right-1.5 min-w-4 rounded-full bg-primary px-1 text-center text-[10px] leading-4 font-semibold text-primary-foreground"
              >
                {highlights.length}
              </span>
            )}
          </Button>
          {online && (
            <ArticleLabelsSheet
              labels={labels}
              selectedIds={articleLabelIds}
              onToggleLabel={handleToggleArticleLabel}
              onCreateLabel={(name, color) => createLabel(name, color, session.user.id)}
            />
          )}
          <ReadingSettingsPanel settings={readingSettings} onSettingsChange={updateSettings} />
        </div>

        {assignedLabels.length > 0 && (
          <div className="flex flex-wrap gap-1.5" data-slot="article-labels">
            {assignedLabels.map((label) => (
              <LabelBadge
                key={label.id}
                label={label}
                onRemove={() => void handleToggleArticleLabel(label.id)}
              />
            ))}
          </div>
        )}

        {labelError && (
          <p role="alert" className="text-sm text-destructive">{labelError}</p>
        )}

        {highlightError && (
          <p role="alert" className="text-sm text-destructive">{highlightError}</p>
        )}

        <ReadingCard
          ref={contentRef}
          {...(readingSettings.font === 'default' ? {} : { 'data-font': readingSettings.font })}
          className="prose article-prose article-reading"
          style={
            {
              fontSize: TEXT_SIZE_FONT_SIZES[readingSettings.textSize],
              '--reading-line-height': LINE_SPACING_VALUES[readingSettings.lineSpacing],
            } as CSSProperties
          }
          onMouseUp={syncSelection}
          onTouchEnd={syncSelection}
          onClick={handleContentClick}
          onKeyDown={handleContentKeyDown}
          onErrorCapture={handleContentError}
          dangerouslySetInnerHTML={articleBodyHtml}
        />
      </article>

      {pendingSelection && (
        <div
          ref={selectionBarRef}
          role="region"
          aria-label="Text selection actions"
          onMouseDown={(e) => e.preventDefault()}
          className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-popover/95 px-4 pt-3 pb-[max(var(--safe-b),0.75rem)] shadow-lg backdrop-blur-xs"
        >
          <div className="mx-auto flex w-full max-w-2xl items-center gap-2">
            <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
              “{pendingSelection.text}”
            </p>
            <Button
              size="sm"
              className="min-h-11 gap-1.5"
              onClick={() => void handleCreateHighlight(false)}
            >
              <HighlighterIcon aria-hidden="true" className="size-4" />
              Highlight
            </Button>
            <Button
              size="sm"
              variant="secondary"
              className="min-h-11 gap-1.5"
              onClick={() => void handleCreateHighlight(true)}
            >
              <MessageSquarePlusIcon aria-hidden="true" className="size-4" />
              Add note
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label="Dismiss selection"
              className="size-11 shrink-0 text-muted-foreground"
              onClick={() => {
                window.getSelection()?.removeAllRanges()
                setPendingSelection(null)
              }}
            >
              <XIcon aria-hidden="true" className="size-4" />
            </Button>
          </div>
        </div>
      )}

      <HighlightsSheet
        open={highlightsOpen}
        onOpenChange={(open) => {
          setHighlightsOpen(open)
          if (!open) setEditingHighlightId(null)
        }}
        highlights={highlights}
        editingId={editingHighlightId}
        onEditingIdChange={setEditingHighlightId}
        onSaveNote={updateHighlightNote}
        onDeleteHighlight={deleteHighlight}
      />
    </ReaderShell>
  )
}
