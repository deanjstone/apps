import { useMemo } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { BlocksIcon, HouseIcon, SettingsIcon } from 'lucide-react'
import { AppShell, type ShellSection } from '@/components/app-shell'
import { ShellTransitionProvider, TransitionLink } from '@/components/shell-transition'
import type { NavLinkProps } from '@/lib/nav-link'
import type { useThemePreference } from '@/hooks/use-theme-preference'
import { SHELL_APP, SWITCHER_APPS } from '../lib/apps'
import { isShellPath, navFor, sectionsFor } from '../lib/shell-nav'

// A mounted module has no entry here and takes the generic icon until its merge ticket adds one.
const SECTION_ICONS: Record<string, ShellSection['icon']> = {
  home: <HouseIcon />,
  settings: <SettingsIcon />,
}

// A shell route navigates in-app behind the page transition; everything else, including the
// reader, briefings and jobs apps served from the same origin, loads as a page.
function renderLink({ href, children, ...props }: NavLinkProps) {
  return isShellPath(href) ? (
    <TransitionLink to={href} {...props}>
      {children}
    </TransitionLink>
  ) : (
    <a href={href} {...props}>
      {children}
    </a>
  )
}

// The avatar's initials: the first letters of the first two words of the display name.
function initialsFor(displayName: string) {
  return displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('') || '?'
}

interface ShellLayoutProps {
  session: Session
  theme: ReturnType<typeof useThemePreference>
}

// The frame around every signed-in page: header, bottom tabs on a phone, sidebar from
// 1024px. The theme choice comes from the app root so the app switcher and the settings page share it.
export default function ShellLayout({ session, theme }: ShellLayoutProps) {
  const { pathname } = useLocation()
  const { activeSectionId, back } = navFor(pathname)
  const sections = useMemo(() => sectionsFor().map((section) => ({ ...section, icon: SECTION_ICONS[section.id] ?? <BlocksIcon /> })), [])
  const displayName =
    (session.user.user_metadata?.display_name as string | undefined) ??
    session.user.email?.split('@')[0] ??
    'Account'
  const avatarUrl = session.user.user_metadata?.avatar_url as string | undefined

  return (
    <ShellTransitionProvider>
      <AppShell
        appName={SHELL_APP.name}
        currentAppId={SHELL_APP.id}
        apps={SWITCHER_APPS}
        sections={sections}
        activeSectionId={activeSectionId}
        back={back}
        mode={theme.preference.mode}
        onModeChange={theme.setMode}
        switchAppMenu="without-tab-bar"
        switchAppNamesOnly
        colourModeInMore
        hideTabPageHeadings
        profile={{
          label: `Account: ${displayName}`,
          href: '/profile',
          image: avatarUrl,
          initials: initialsFor(displayName),
        }}
        renderLink={renderLink}
      >
        <Outlet context={theme} />
      </AppShell>
    </ShellTransitionProvider>
  )
}
