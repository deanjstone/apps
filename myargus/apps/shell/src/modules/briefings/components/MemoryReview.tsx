import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import type { CorrectionAction, CorrectionRequest, MemoryReview as Memory, ReviewState } from '../lib/briefings'

const STATE_LABEL: Record<ReviewState, string> = {
  pending: 'Kept',
  keep: 'Kept',
  edit: 'Edit queued',
  delete: 'Delete queued',
}

const STATE_NOTE: Partial<Record<ReviewState, string>> = {
  edit: 'The next nightly run replaces its text. Keep undoes it until then.',
  delete: 'The next nightly run deletes it. Keep or Edit changes your mind until then.',
}

interface MemoryReviewListProps {
  memories: Memory[]
  onDecide: (request: CorrectionRequest) => Promise<string | null>
}

export function MemoryReviewList({ memories, onDecide }: MemoryReviewListProps) {
  if (memories.length === 0) {
    return <p className="text-sm text-muted-foreground">No new memories were written last night.</p>
  }
  return (
    <ul className="space-y-3">
      {memories.map((memory) => (
        <MemoryCard key={memory.memory_id} memory={memory} onDecide={onDecide} />
      ))}
    </ul>
  )
}

function MemoryCard({ memory, onDecide }: { memory: Memory; onDecide: MemoryReviewListProps['onDecide'] }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function decide(request: CorrectionRequest) {
    setBusy(true)
    setError(null)
    const failure = await onDecide(request)
    setBusy(false)
    if (failure === null) setEditing(false)
    else setError(failure)
  }

  const quick = (action: Exclude<CorrectionAction, 'edit'>) => () => decide({ memory_id: memory.memory_id, action })
  const hasQueuedChange = memory.state === 'edit' || memory.state === 'delete'

  return (
    <li className="rounded-lg border border-border bg-card p-4 text-card-foreground">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium [overflow-wrap:anywhere]">{memory.title}</p>
          <p className="font-mono text-2xs text-muted-foreground [overflow-wrap:anywhere]">{memory.file}</p>
        </div>
        <div className="flex shrink-0 gap-2">
          {hasQueuedChange && (
            <Button variant="outline" size="sm" className="pointer-coarse:min-h-11" disabled={busy} onClick={quick('keep')}>
              Keep
            </Button>
          )}
          <Button variant="outline" size="sm" className="pointer-coarse:min-h-11" disabled={busy} onClick={() => setEditing(true)}>
            Edit
          </Button>
          <Button variant="destructive" size="sm" className="pointer-coarse:min-h-11" disabled={busy} onClick={quick('delete')}>
            Delete
          </Button>
        </div>
      </div>

      <p className="mt-2 text-xs text-muted-foreground" data-state={memory.state}>
        <span className="font-medium text-foreground">{STATE_LABEL[memory.state]}</span>
        {STATE_NOTE[memory.state] && <> · {STATE_NOTE[memory.state]}</>}
      </p>

      {editing && (
        <form
          className="mt-3 space-y-2"
          onSubmit={(event) => {
            event.preventDefault()
            void decide({ memory_id: memory.memory_id, action: 'edit', text: text.trim() })
          }}
        >
          <Textarea
            aria-label={`Replacement text for ${memory.title}`}
            placeholder="The text this memory should have. The nightly run writes it over the memory's body."
            rows={5}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <div className="flex gap-2">
            <Button type="submit" size="sm" className="pointer-coarse:min-h-11" disabled={busy || text.trim() === ''}>
              Save edit
            </Button>
            <Button type="button" variant="ghost" size="sm" className="pointer-coarse:min-h-11" disabled={busy} onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </li>
  )
}
