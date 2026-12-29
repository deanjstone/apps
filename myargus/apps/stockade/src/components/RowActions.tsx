import { Button } from '@/components/ui/button'

interface RowActionsProps {
  onEdit: () => void
  onDelete: () => void
}

// The Edit and Delete pair that closes a card's second row.
export default function RowActions({ onEdit, onDelete }: RowActionsProps) {
  return (
    <span className="flex gap-2">
      <Button type="button" onClick={onEdit} variant="link" size="xs" className="px-0">Edit</Button>
      <Button type="button" onClick={onDelete} variant="link" size="xs" className="px-0 text-destructive">Delete</Button>
    </span>
  )
}
