import { useState } from 'react'
import { CheckIcon } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { cn } from 'cn'
import type { ActionRow } from '../lib/triage'
import { groupByLabelOrRepo, takeVisible } from '../lib/triage'

interface ActionListProps {
  actions: ActionRow[]
  progress: { done: number; total: number }
  /** Called for a `#section` link, which opens that section and scrolls to it. */
  onJump: (id: string) => void
}

// What the owner must do today, first on the page and never collapsed: numbered steps, each with
// the one recommended action as a button or link. Related steps share a group (a label from the
// digest, else the repo in the title); a group shows five and keeps the rest behind "Show N more".
export function ActionList({ actions, progress, onJump }: ActionListProps) {
  const groups = groupByLabelOrRepo(actions)
  let offset = 0

  return (
    <section id="do-today" aria-labelledby="do-today-heading" className="scroll-mt-[calc(var(--shell-top)+3.75rem)] space-y-3">
      <div className="space-y-2">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="do-today-heading" className="text-lg font-semibold">
            Do today
          </h2>
          <p className="text-sm text-muted-foreground tabular-nums">{progress.total === 0 ? 'Nothing to do' : `${progress.done} of ${progress.total} done`}</p>
        </div>
        {progress.total > 0 && (
          <div
            role="progressbar"
            aria-label="Done today"
            aria-valuemin={0}
            aria-valuemax={progress.total}
            aria-valuenow={progress.done}
            className="h-2 overflow-hidden rounded-full bg-muted"
          >
            <div className="h-full rounded-full bg-primary" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
          </div>
        )}
      </div>

      {actions.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nothing needs you today.</p>
      ) : (
        groups.map((group) => {
          const start = offset + 1
          offset += group.items.length
          return <ActionGroup key={group.label} label={groups.length > 1 ? group.label : null} actions={group.items} start={start} onJump={onJump} />
        })
      )}
    </section>
  )
}

function ActionGroup({ label, actions, start, onJump }: { label: string | null; actions: ActionRow[]; start: number; onJump: (id: string) => void }) {
  const [expanded, setExpanded] = useState(false)
  const { visible, hidden } = takeVisible(actions, expanded)

  return (
    <div className="space-y-2">
      {label && (
        <h3 className="flex items-baseline gap-2 px-1 text-sm font-medium">
          <span className="min-w-0 truncate">{label}</span>
          <span className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums">{actions.length}</span>
        </h3>
      )}
      <ol start={start} role="list" className="m-0 flex list-none flex-col gap-2 p-0">
        {visible.map((action, index) => (
          <li key={action.id} className="flex min-w-0 items-start gap-3 rounded-xl border border-border bg-card p-3">
            <span aria-hidden className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium tabular-nums">
              {action.done ? <CheckIcon className="size-3.5" /> : start + index}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="min-w-0">
                <p className={cn('text-sm font-medium [overflow-wrap:anywhere]', action.done && 'text-muted-foreground line-through')}>{action.title}</p>
                {action.detail && <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{action.detail}</p>}
              </div>
              {action.done ? (
                <p className="text-xs text-muted-foreground">Done</p>
              ) : (
                action.action && <ActionControl action={action.action} onJump={onJump} />
              )}
            </div>
          </li>
        ))}
      </ol>
      {hidden > 0 && (
        <Button type="button" variant="outline" className="min-h-11 w-full" onClick={() => setExpanded(true)}>
          Show {hidden} more
        </Button>
      )}
    </div>
  )
}

function ActionControl({ action, onJump }: { action: NonNullable<ActionRow['action']>; onJump: (id: string) => void }) {
  if (action.href === null) return <p className="text-sm text-muted-foreground">Next: {action.label}</p>
  const section = action.href.startsWith('#') ? action.href.slice(1) : null
  return (
    <a
      href={action.href}
      className={cn(buttonVariants({ size: 'lg' }), 'min-h-11 w-full justify-center sm:w-fit')}
      {...(section === null ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      onClick={(event) => {
        if (section === null) return
        event.preventDefault()
        onJump(section)
      }}
    >
      {action.label}
    </a>
  )
}
