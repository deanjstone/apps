import { useEffect, useState } from 'react'
import { MessageSquarePlusIcon, PencilIcon, Trash2Icon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import type { Highlight } from '../hooks/useHighlights'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  highlights: Highlight[]
  editingId: string | null
  onEditingIdChange: (id: string | null) => void
  onSaveNote: (id: string, note: string | null) => Promise<void>
  onDeleteHighlight: (id: string) => Promise<void>
}

export default function HighlightsSheet({
  open,
  onOpenChange,
  highlights,
  editingId,
  onEditingIdChange,
  onSaveNote,
  onDeleteHighlight,
}: Props) {
  const [draftNote, setDraftNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  useEffect(() => {
    if (!editingId) {
      setDraftNote('')
      return
    }
    const target = highlights.find((h) => h.id === editingId)
    setDraftNote(target?.note ?? '')
    setActionError(null)
  }, [editingId, highlights])

  async function handleSave(id: string) {
    setSaving(true)
    setActionError(null)
    try {
      await onSaveNote(id, draftNote)
      onEditingIdChange(null)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to save note')
    } finally {
      setSaving(false)
    }
  }

  async function handleDeleteNote(id: string) {
    setSaving(true)
    setActionError(null)
    try {
      await onSaveNote(id, null)
      if (editingId === id) onEditingIdChange(null)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete note')
    } finally {
      setSaving(false)
    }
  }

  async function handleDeleteHighlight(id: string) {
    setSaving(true)
    setActionError(null)
    try {
      await onDeleteHighlight(id)
      if (editingId === id) onEditingIdChange(null)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete highlight')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto rounded-t-xl">
        <SheetHeader>
          <SheetTitle>Highlights ({highlights.length})</SheetTitle>
          <SheetDescription>Select text in the article to highlight it. Tap a highlight to add or edit a note.</SheetDescription>
        </SheetHeader>

        <div className="flex flex-col gap-4 overflow-y-auto px-4 pb-4">
          {actionError && (
            <p role="alert" className="text-sm text-destructive">{actionError}</p>
          )}

          {highlights.length === 0 ? (
            <p className="text-sm text-muted-foreground">No highlights yet. Select text in the article to highlight it.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {highlights.map((highlight) => {
                const isEditing = editingId === highlight.id
                return (
                  <li
                    key={highlight.id}
                    data-slot="highlight-item"
                    className="flex flex-col gap-2.5 rounded-lg border border-border bg-card p-3"
                  >
                    <blockquote className="border-l-2 border-primary pl-3 text-sm text-foreground">
                      {highlight.text}
                    </blockquote>

                    {isEditing ? (
                      <div className="flex flex-col gap-2">
                        <Textarea
                          aria-label="Highlight note"
                          placeholder="Write a note…"
                          value={draftNote}
                          onChange={(e) => setDraftNote(e.target.value)}
                          rows={3}
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            size="sm"
                            className="min-h-10"
                            disabled={saving}
                            onClick={() => handleSave(highlight.id)}
                          >
                            Save note
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="min-h-10"
                            disabled={saving}
                            onClick={() => onEditingIdChange(null)}
                          >
                            Cancel
                          </Button>
                          {highlight.note && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="min-h-10 text-destructive hover:text-destructive"
                              disabled={saving}
                              onClick={() => handleDeleteNote(highlight.id)}
                            >
                              Delete note
                            </Button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <>
                        {highlight.note && (
                          <p className="text-sm text-muted-foreground whitespace-pre-wrap">{highlight.note}</p>
                        )}
                        <div className="flex flex-wrap items-center gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            className="min-h-10 gap-1.5"
                            disabled={saving}
                            onClick={() => onEditingIdChange(highlight.id)}
                          >
                            {highlight.note ? (
                              <>
                                <PencilIcon aria-hidden="true" className="size-3.5" />
                                Edit note
                              </>
                            ) : (
                              <>
                                <MessageSquarePlusIcon aria-hidden="true" className="size-3.5" />
                                Add note
                              </>
                            )}
                          </Button>
                          {highlight.note && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="min-h-10 text-muted-foreground"
                              disabled={saving}
                              onClick={() => handleDeleteNote(highlight.id)}
                            >
                              Delete note
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            className="ml-auto min-h-10 gap-1.5 text-destructive hover:text-destructive"
                            disabled={saving}
                            onClick={() => handleDeleteHighlight(highlight.id)}
                          >
                            <Trash2Icon aria-hidden="true" className="size-3.5" />
                            Delete highlight
                          </Button>
                        </div>
                      </>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
