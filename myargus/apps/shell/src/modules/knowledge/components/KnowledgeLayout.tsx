import { Outlet, useOutletContext } from 'react-router-dom'
import { ArrowLeftIcon } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useEmbedProgress } from '../hooks/useEmbedProgress'
import { navFor, SECTIONS } from '../lib/knowledge-nav'
import { ModuleLink, useModulePathname } from '../lib/module-base'
import EmbedProgressBanner, { isDownloading } from './EmbedProgressBanner'

// The frame of the module inside the shell's own: a row of the module's sections (the shell
// frame carries the one header, nav and sign-out), the back link on a detail page and the model
// download strip. The shell's theme choice passes straight on to the pages.
export default function KnowledgeLayout() {
  const theme = useOutletContext<unknown>()
  const { activeSectionId, back } = navFor(useModulePathname())
  const embedProgress = useEmbedProgress()

  return (
    <div className="space-y-6">
      <nav aria-label="Knowledge sections" className="flex flex-wrap items-center gap-1">
        {back && (
          <ModuleLink to={back.href} className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'me-2')}>
            <ArrowLeftIcon data-icon="inline-start" />
            {back.label}
          </ModuleLink>
        )}
        {SECTIONS.map((section) => (
          <ModuleLink
            key={section.id}
            to={section.href}
            aria-current={section.id === activeSectionId ? 'page' : undefined}
            className={buttonVariants({ variant: section.id === activeSectionId ? 'secondary' : 'ghost', size: 'sm' })}
          >
            {section.label}
          </ModuleLink>
        ))}
      </nav>
      {isDownloading(embedProgress) && (
        <div role="status" className="rounded-lg border border-border bg-card p-3">
          <EmbedProgressBanner progress={embedProgress} />
        </div>
      )}
      <Outlet context={theme} />
    </div>
  )
}
