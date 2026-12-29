import type { ReactNode } from 'react'
import { BoxesIcon, LogOutIcon, MapPinIcon, PackageIcon, SettingsIcon, ShoppingCartIcon, TagsIcon, TriangleAlertIcon } from 'lucide-react'
import { AppShell, type ShellSection } from '@/components/app-shell'
import { Button } from '@/components/ui/button'
import type { ModePreference } from '@/lib/theme-preference'
import { supabase } from '../lib/supabase'
import { STOCKADE_APP, SWITCHER_APPS } from '../lib/apps'
import { SECTIONS, type Route } from '../lib/nav'

const SECTION_ICONS: Record<Route, ShellSection['icon']> = {
  items: <BoxesIcon />,
  products: <PackageIcon />,
  lowstock: <TriangleAlertIcon />,
  shopping: <ShoppingCartIcon />,
  locations: <MapPinIcon />,
  categories: <TagsIcon />,
  settings: <SettingsIcon />,
}

const SHELL_SECTIONS: ShellSection[] = SECTIONS.map((section) => ({ ...section, icon: SECTION_ICONS[section.id] }))

interface AppLayoutProps {
  route: Route
  mode: ModePreference
  onModeChange: (mode: ModePreference) => void
  children: ReactNode
}

// The frame around every signed-in page: header, bottom tabs on a phone, sidebar from
// 1024px. The links are plain anchors with `#route` hrefs, which is all hash routing needs.
export default function AppLayout({ route, mode, onModeChange, children }: AppLayoutProps) {
  return (
    // Keyed on the route: a hash link does not reload the page, and the shell's More sheet
    // has no way to close itself, so a new shell per route is what shuts it after a choice.
    <AppShell
      key={route}
      appName={STOCKADE_APP.name}
      currentAppId={STOCKADE_APP.id}
      apps={SWITCHER_APPS}
      sections={SHELL_SECTIONS}
      activeSectionId={route}
      mode={mode}
      onModeChange={onModeChange}
      headerActions={
        <Button variant="ghost" size="icon" aria-label="Sign out" onClick={() => void supabase.auth.signOut()}>
          <LogOutIcon />
        </Button>
      }
    >
      {children}
    </AppShell>
  )
}
