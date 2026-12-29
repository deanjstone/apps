import { XIcon } from 'lucide-react'
import type { Label } from '../hooks/useLabels'
import { Button } from '@/components/ui/button'

interface Props {
  label: Label
  onRemove?: () => void
}

// The label's colour is the owner's own pick, so it stays inline. The text is the page
// foreground, with the colour as a dot and tint: a pale pick (yellow) stays readable on a light page.
export default function LabelBadge({ label, onRemove }: Props) {
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full py-0.5 pr-2 pl-2.5 text-2xs font-medium text-foreground"
      style={{ backgroundColor: `${label.color}22`, border: `1px solid ${label.color}66` }}
    >
      <span aria-hidden="true" className="size-2 rounded-full" style={{ backgroundColor: label.color }} />
      {label.name}
      {onRemove && (
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={`Remove label ${label.name}`}
          onClick={onRemove}
          className="size-auto rounded-full leading-none text-inherit transition-opacity hover:bg-transparent hover:text-inherit hover:opacity-70 pointer-coarse:-mx-3 pointer-coarse:-my-3"
        >
          <XIcon aria-hidden="true" className="size-3" />
        </Button>
      )}
    </span>
  )
}
