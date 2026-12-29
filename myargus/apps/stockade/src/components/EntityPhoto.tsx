import { useEffect, useState } from 'react'
import { getPrimaryAttachment } from '../lib/shared'
import type { EntityType } from '../lib/types'

interface EntityPhotoProps {
  entityType: EntityType
  entityId: string
  alt: string
  /** Bump to refetch after an upload replaces the primary attachment. */
  refreshKey?: number
  className?: string
  children?: React.ReactNode
}

// Photo slot with its own fetch. Items, products and low-stock all showed a
// thumbnail by writing innerHTML into a [data-photo-slot] after the list had
// rendered; this keeps the fetch attached to the row that needs it.
export default function EntityPhoto({
  entityType,
  entityId,
  alt,
  refreshKey = 0,
  className = 'w-12 h-12 rounded-lg bg-muted shrink-0 flex items-center justify-center text-muted-foreground text-2xs',
  children,
}: EntityPhotoProps) {
  const [url, setUrl] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    setUrl(null)
    getPrimaryAttachment(entityType, entityId)
      .then(u => {
        if (active) setUrl(u)
      })
      .catch((err: unknown) => {
        console.error('Failed to load entity photo', err)
      })
    return () => {
      active = false
    }
  }, [entityType, entityId, refreshKey])

  return (
    <div className={className}>
      {url ? <img src={url} alt={alt} className="w-full h-full rounded-lg object-cover" /> : children}
    </div>
  )
}
