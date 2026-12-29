import { useState, useRef, useEffect } from 'react'
import { saveUrl } from '../lib/reader-api'
import type { SavedArticle } from '../lib/reader-api'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'

interface Props {
  token: string
  onSaved: (article: SavedArticle) => Promise<void>
  onClose: () => void
}

// The paste dialog shares the share sheet's server-side save: one request
// extracts and stores the article, so a re-saved URL keeps its reading state.
export default function SaveUrlDialog({ token, onSaved, onClose }: Props) {
  const [url, setUrl] = useState('')
  const [status, setStatus] = useState<'idle' | 'saving' | 'done' | 'error'>('idle')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = url.trim()
    if (!trimmed) return

    setStatus('saving')
    setErrorMsg(null)

    try {
      const article = await saveUrl(trimmed, token)
      await onSaved(article)
      setStatus('done')
      setTimeout(onClose, 800)
    } catch (err) {
      setStatus('error')
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save article')
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent showCloseButton={false} initialFocus={() => inputRef.current} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Save article</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            ref={inputRef}
            type="url"
            required
            value={url}
            onChange={e => setUrl(e.target.value)}
            placeholder="https://example.com/article"
            disabled={status !== 'idle' && status !== 'error'}
          />

          {status === 'error' && errorMsg && (
            <p className="text-sm text-destructive">{errorMsg}</p>
          )}

          {status === 'done' && (
            <p className="text-sm text-success">Saved!</p>
          )}

          <div className="flex gap-3">
            <Button
              type="submit"
              disabled={status === 'saving' || status === 'done'}
              className="flex-1"
            >
              {status === 'saving' ? 'Saving…'
                : status === 'done' ? 'Saved!'
                : 'Save'}
            </Button>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
