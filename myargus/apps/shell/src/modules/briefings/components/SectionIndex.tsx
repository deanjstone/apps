export interface IndexEntry {
  id: string
  label: string
  count: number | null
}

// The jump bar: one chip per section, sticky under the shell header so it stays in reach of a
// thumb. It scrolls sideways inside itself, never the page. A chip is a real link to the section's
// id, so it works without script; the click handler also opens a closed section.
export function SectionIndex({ entries, onJump }: { entries: IndexEntry[]; onJump: (id: string) => void }) {
  return (
    <nav
      aria-label="Jump to a section"
      className="sticky top-(--shell-top) z-20 -mx-1 bg-background/95 px-1 py-1.5 backdrop-blur supports-[backdrop-filter]:bg-background/80"
    >
      <ul role="list" className="m-0 flex list-none snap-x gap-2 overflow-x-auto p-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {entries.map((entry) => (
          <li key={entry.id} className="shrink-0 snap-start">
            <a
              href={`#${entry.id}`}
              onClick={(event) => {
                event.preventDefault()
                onJump(entry.id)
              }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-background px-3.5 text-sm font-medium outline-none hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              {entry.label}
              {entry.count !== null && <span className="text-xs font-normal text-muted-foreground tabular-nums">{entry.count}</span>}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
