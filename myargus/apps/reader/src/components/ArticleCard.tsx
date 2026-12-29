import { Link } from 'react-router-dom'
import { ArchiveIcon, StarIcon } from 'lucide-react'
import { CardListItem } from '@/components/card-list'
import type { Article } from '../hooks/useArticles'

interface Props {
  article: Article
  onArchive: (id: string) => void
  onToggleFavorite: (id: string, current: boolean) => void
  readOnly?: boolean
}

// One article as a compact one-line card: the title (a link stretched over the whole card),
// then its details on one line that truncates. Swiping right saves it, left archives it; the
// same actions are real buttons after the card for keyboard and screen readers.
export default function ArticleCard({ article, onArchive, onToggleFavorite, readOnly = false }: Props) {
  const domain = (() => {
    try { return new URL(article.url).hostname.replace('www.', '') }
    catch { return article.site_name ?? '' }
  })()

  const inProgress = article.reading_progress > 0 && article.reading_progress < 95
  const line = [
    domain,
    article.reading_time_mins ? `${article.reading_time_mins} min read` : null,
    inProgress ? `${article.reading_progress}%` : null,
  ].filter(Boolean).join(' · ')

  return (
    <CardListItem
      compact
      className="relative"
      title={
        <Link to={`/article/${article.id}`} className="outline-none after:absolute after:inset-0">
          {article.title ?? article.url}
        </Link>
      }
      branch={line ? <span title={article.description ?? line}>{line}</span> : undefined}
      swipe={readOnly ? undefined : {
        left: {
          icon: <ArchiveIcon aria-hidden="true" className="size-4" />,
          label: 'Archive',
          handler: () => onArchive(article.id),
          colour: 'warning',
        },
        right: {
          icon: <StarIcon aria-hidden="true" className="size-4" />,
          label: article.is_favorite ? 'Unsave' : 'Save',
          handler: () => onToggleFavorite(article.id, article.is_favorite),
          colour: 'primary',
        },
      }}
    />
  )
}
