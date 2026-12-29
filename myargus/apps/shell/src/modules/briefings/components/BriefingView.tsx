import { useMemo, useState } from 'react'
import { PageHeader } from '@/components/page-header'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Button } from '@/components/ui/button'
import { useRememberedOpen } from '../hooks/use-remembered-open'
import type { Briefing, CorrectionRequest } from '../lib/briefings'
import { formatDay, formatLocalTime } from '../lib/dates'
import { Markdown } from '../lib/markdown'
import { buildSections, progressOf, type Section, type Subsection } from '../lib/sections'
import { buildActions, takeVisible } from '../lib/triage'
import { ActionList } from './ActionList'
import { GroupedRows } from './GroupedRows'
import { MemoryReviewList } from './MemoryReview'
import { SectionIndex, type IndexEntry } from './SectionIndex'

interface BriefingViewProps {
  briefing: Briefing
  onDecide: (request: CorrectionRequest) => Promise<string | null>
}

const scrollTo = (id: string) => {
  // After the section has opened, so the page lands on its heading and not where it used to end.
  window.setTimeout(() => document.getElementById(id)?.scrollIntoView?.({ block: 'start' }), 0)
}

// The day, action first: what to do today, then a jump bar, then every other section as an
// accordion with a one-line header. Sections that need action start open; the owner's open and
// closed choices are remembered per section on this device.
export function BriefingView({ briefing, onDecide }: BriefingViewProps) {
  const sections = useMemo(() => buildSections(briefing), [briefing])
  const actions = useMemo(() => buildActions(briefing), [briefing])
  const progress = progressOf(briefing)
  const remembered = useRememberedOpen(Object.fromEntries(sections.map((section) => [section.id, section.defaultOpen])))

  const jump = (id: string) => {
    if (sections.some((section) => section.id === id)) remembered.reveal(id)
    scrollTo(id)
  }

  const index: IndexEntry[] = [
    { id: 'do-today', label: 'Do today', count: actions.filter((action) => !action.done).length },
    ...sections.map((section) => ({ id: section.id, label: section.title, count: section.count })),
  ]
  const built = briefing.digest ? `Digest built ${formatLocalTime(briefing.digest.built_at)}` : `Updated ${formatLocalTime(briefing.updated_at)}`

  return (
    <article className="space-y-5">
      <PageHeader title={formatDay(briefing.date)} description={built} />
      <SectionIndex entries={index} onJump={jump} />
      <ActionList actions={actions} progress={progress} onJump={jump} />
      {sections.length > 0 && (
        <>
        <h2 className="sr-only">Sections</h2>
        <Accordion multiple value={remembered.open} onValueChange={(next) => remembered.onValueChange(next as string[])} className="gap-2">
          {sections.map((section) => (
            <AccordionItem key={section.id} value={section.id} id={section.id} className="scroll-mt-[calc(var(--shell-top)+3.75rem)] rounded-xl border border-border px-3 not-last:border-b">
              <AccordionTrigger className="min-h-11 min-w-0 items-center">
                <SectionHeader section={section} />
              </AccordionTrigger>
              <AccordionContent>
                <SectionBody section={section} briefing={briefing} onDecide={onDecide} />
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
        </>
      )}
    </article>
  )
}

function SectionHeader({ section }: { section: Section }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5 pr-2">
      <span className="flex items-baseline gap-2">
        <span className="text-base font-semibold">{section.title}</span>
        <span className="text-xs font-normal text-muted-foreground tabular-nums">{section.count}</span>
      </span>
      <span className="truncate text-xs font-normal text-muted-foreground">{section.summary}</span>
    </span>
  )
}

function SectionBody({ section, briefing, onDecide }: { section: Section; briefing: Briefing; onDecide: BriefingViewProps['onDecide'] }) {
  return (
    <div className="space-y-4 pb-2">
      {section.id === 'memories' && <MemoryCards briefing={briefing} onDecide={onDecide} />}
      <Subsections section={section} />
    </div>
  )
}

function MemoryCards({ briefing, onDecide }: { briefing: Briefing; onDecide: BriefingViewProps['onDecide'] }) {
  const [expanded, setExpanded] = useState(false)
  const { visible, hidden } = takeVisible(briefing.memories, expanded)
  if (briefing.memories.length === 0) return null
  return (
    <div className="space-y-3">
      <MemoryReviewList memories={visible} onDecide={onDecide} />
      {hidden > 0 && (
        <Button type="button" variant="outline" className="min-h-11 w-full" onClick={() => setExpanded(true)}>
          Show {hidden} more
        </Button>
      )}
    </div>
  )
}

// One subsection shows as plain rows; several become a nested accordion, closed, so the
// section's count and summary are what the owner reads first. A section that needs action opens
// its parts too, so nothing that needs action hides; the first news topic starts open.
function Subsections({ section }: { section: Section }) {
  const scoped = (subsection: Subsection) => `${section.id}:${subsection.id}`
  const remembered = useRememberedOpen(Object.fromEntries(section.subsections.map((subsection, index) => [scoped(subsection), section.defaultOpen || (section.id === 'news' && index === 0)])))

  if (section.subsections.length === 0) return null
  if (section.subsections.length === 1 && section.subsections[0].markdown === undefined) {
    return <GroupedRows groups={section.subsections[0].groups} />
  }
  return (
    <Accordion multiple value={remembered.open} onValueChange={(next) => remembered.onValueChange(next as string[])} className="gap-1">
      {section.subsections.map((subsection) => (
        <AccordionItem key={subsection.id} value={scoped(subsection)} className="rounded-lg bg-muted/40 px-3 not-last:border-b-0">
          <AccordionTrigger className="min-h-11 min-w-0 items-center">
            <span className="flex min-w-0 flex-1 flex-col gap-0.5 pr-2">
              <span className="flex items-baseline gap-2">
                <span className="text-sm font-medium">{subsection.title}</span>
                {subsection.markdown === undefined && <span className="text-xs font-normal text-muted-foreground tabular-nums">{subsection.count}</span>}
              </span>
              {subsection.markdown !== undefined && subsection.summary && <span className="truncate text-xs font-normal text-muted-foreground">{subsection.summary}</span>}
            </span>
          </AccordionTrigger>
          <AccordionContent>
            <div className="pb-2">{subsection.markdown !== undefined ? <Markdown source={subsection.markdown} /> : <GroupedRows groups={subsection.groups} headingLevel={4} />}</div>
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  )
}
