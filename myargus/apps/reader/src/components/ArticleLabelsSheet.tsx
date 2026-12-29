import { useState } from 'react'
import { CheckIcon, TagIcon } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import type { Label } from '../hooks/useLabels'

const DEFAULT_NEW_LABEL_COLOR = '#6366f1'

interface Props {
  labels: Label[]
  selectedIds: string[]
  onToggleLabel: (labelId: string) => Promise<void>
  onCreateLabel: (name: string, color: string) => Promise<Label>
}

export default function ArticleLabelsSheet({ labels, selectedIds, onToggleLabel, onCreateLabel }: Props) {
  const [newName, setNewName] = useState('')
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = newName.trim()
    if (!trimmed) return
    setCreating(true)
    setError(null)
    try {
      const created = await onCreateLabel(trimmed, DEFAULT_NEW_LABEL_COLOR)
      setNewName('')
      await onToggleLabel(created.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create label')
    } finally {
      setCreating(false)
    }
  }

  const trigger = (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Article labels"
      className={cn('size-11', selectedIds.length > 0 ? 'text-primary' : 'text-muted-foreground')}
    >
      <TagIcon aria-hidden="true" />
    </Button>
  )

  return (
    <Sheet>
      <SheetTrigger render={trigger} />
      <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto rounded-t-xl">
        <SheetHeader>
          <SheetTitle>Article labels</SheetTitle>
          <SheetDescription>Assign one or more labels to filter this article in your library.</SheetDescription>
        </SheetHeader>

        <div className="flex flex-col gap-4 overflow-y-auto px-4 pb-4">
          {labels.length === 0 ? (
            <p className="text-sm text-muted-foreground">No labels yet. Create one below.</p>
          ) : (
            <div role="group" aria-label="Choose labels" className="flex flex-col gap-1.5">
              {labels.map((label) => {
                const selected = selectedIds.includes(label.id)
                return (
                  <Button
                    key={label.id}
                    type="button"
                    variant={selected ? 'secondary' : 'ghost'}
                    aria-pressed={selected}
                    onClick={() => void onToggleLabel(label.id)}
                    className="min-h-11 w-full justify-between px-3"
                  >
                    <span className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="size-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: label.color }}
                      />
                      <span>{label.name}</span>
                    </span>
                    {selected && <CheckIcon aria-hidden="true" className="size-4 text-primary" />}
                  </Button>
                )
              })}
            </div>
          )}

          <form onSubmit={handleCreate} className="flex gap-2 border-t border-border pt-3">
            <Input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="New label name"
              aria-label="New label name"
              maxLength={32}
              className="flex-1"
            />
            <Button type="submit" disabled={creating || !newName.trim()} className="min-h-10">
              {creating ? '…' : 'Add'}
            </Button>
          </form>

          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </div>
      </SheetContent>
    </Sheet>
  )
}
