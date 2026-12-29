import { useOutletContext } from 'react-router-dom'
import { TransitionLink } from '@/components/shell-transition'
import { ChevronRightIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { supabase } from '@/lib/supabase'
import { useFontPreference } from '@/hooks/use-font-preference'
import { themeCookieDomain } from '@/lib/theme-domain'
import { ALL_THEMES } from '@/lib/theme-preference'
import { AppearanceSection, SettingsPage, SettingsSection } from '@/components/settings-page'
import type { useThemePreference } from '@/hooks/use-theme-preference'

export type ThemeControls = ReturnType<typeof useThemePreference>

const ROW_CLASS =
  'flex min-h-11 items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3 text-sm font-medium outline-none transition-colors hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50'

interface SettingsProps {
  theme: ThemeControls
}

export default function Settings({ theme }: SettingsProps) {
  const font = useFontPreference({ cookieDomain: themeCookieDomain(window.location.hostname) })
  return (
    <SettingsPage description="How myargus looks on this device, and how you sign in.">
      <AppearanceSection
        preference={theme.preference}
        onThemeChange={theme.setTheme}
        onModeChange={theme.setMode}
        themes={ALL_THEMES}
        font={font.font}
        onFontChange={font.setFont}
      />
      <SettingsSection title="Account">
        <ul className="flex flex-col gap-2">
          <li>
            <TransitionLink to="/settings/passkeys" className={ROW_CLASS}>
              Passkeys
              <ChevronRightIcon aria-hidden="true" className="size-4 text-muted-foreground" />
            </TransitionLink>
          </li>
          <li>
            <TransitionLink to="/profile" className={ROW_CLASS}>
              Profile
              <ChevronRightIcon aria-hidden="true" className="size-4 text-muted-foreground" />
            </TransitionLink>
          </li>
        </ul>
        <p className="mt-4 text-sm text-muted-foreground">
          Sign out of this device from Profile. This ends your session on every device you are signed in on.
        </p>
        <Button variant="outline" className="mt-2" onClick={() => void supabase.auth.signOut({ scope: 'global' })}>
          Sign out of all devices
        </Button>
      </SettingsSection>
    </SettingsPage>
  )
}

// The route element: the layout hands the shared theme choice down through the outlet.
export function SettingsRoute() {
  return <Settings theme={useOutletContext<ThemeControls>()} />
}
