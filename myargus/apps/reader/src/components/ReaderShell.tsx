import { useMemo } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { BookOpenIcon, SettingsIcon } from 'lucide-react'
import { AppShell, type ShellSection } from '@/components/app-shell'
import type { NavLinkProps } from '@/lib/nav-link'
import { buttonVariants } from '@/components/ui/button'
import { cn } from 'cn'
import { READER_APP, SWITCHER_APPS } from '../lib/apps'
import { navFor, routerPathFor, sections, SETTINGS_HREF, type SectionId } from '../lib/reader-nav'
import { useTheme } from '../hooks/theme-context'
import OfflineBanner from './OfflineBanner'

const SECTION_ICONS: Record<SectionId, ShellSection['icon']> = {
  library: <BookOpenIcon />,
}

// A link under /reader/ navigates in-app; the shell, briefings and the other apps load as pages.
function renderLink({ href, children, ...props }: NavLinkProps) {
  const route = routerPathFor(href)
  return route === null ? (
    <a href={href} {...props}>
      {children}
    </a>
  ) : (
    <Link to={route} {...props}>
      {children}
    </Link>
  )
}

interface ReaderShellProps {
  /** Page controls, shown in the header before Settings. */
  headerActions?: React.ReactNode
  /** The page's one primary action; the library's round plus button docks bottom right. */
  primaryAction?: React.ReactNode
  /** Draw the primary action as a floating round button, bottom right. */
  primaryActionRound?: boolean
  /** The round action's accessible name, needed when it carries no label of its own. */
  primaryActionLabel?: string
  /** Focus mode: no header or bars, the whole screen to the page and just a back control. Used while reading. */
  focus?: boolean
  children: React.ReactNode
}

// The frame around every signed-in page: a header, and no tab bar, because the library is the only
// section (Settings opens from the header). Focus mode drops the chrome for reading.
export default function ReaderShell({
  headerActions,
  primaryAction,
  primaryActionRound,
  primaryActionLabel,
  focus = false,
  children,
}: ReaderShellProps) {
  const { pathname } = useLocation()
  const theme = useTheme()
  const { activeSectionId, back } = navFor(pathname)
  const tabs = useMemo(() => sections.map((section) => ({ ...section, icon: SECTION_ICONS[section.id] })), [])
  const isLibrary = pathname === '/' || pathname === ''
  const pageTitle = !focus && isLibrary ? 'Library' : undefined

  const actionProps = primaryActionRound && primaryActionLabel
    ? { primaryActionRound: true as const, primaryActionLabel }
    : { primaryActionRound: false as const }

  return (
    <AppShell
      appName={READER_APP.name}
      currentAppId={READER_APP.id}
      apps={SWITCHER_APPS}
      sections={tabs}
      activeSectionId={activeSectionId}
      back={back}
      chrome={focus ? 'none' : 'full'}
      autoHideHeader
      pageTitle={pageTitle}
      titleMenu={Boolean(pageTitle)}
      switchAppNamesOnly
      mode={theme.preference.mode}
      onModeChange={theme.setMode}
      primaryAction={primaryAction}
      {...actionProps}
      renderLink={renderLink}
      headerActions={
        <>
          {headerActions}
          {renderLink({
            href: SETTINGS_HREF,
            'aria-label': 'Settings',
            className: cn(buttonVariants({ variant: 'ghost', size: 'icon' }), 'size-11'),
            children: <SettingsIcon aria-hidden="true" />,
          })}
        </>
      }
    >
      <OfflineBanner />
      {children}
    </AppShell>
  )
}
