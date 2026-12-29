import { ExternalLinkIcon } from 'lucide-react'
import { AppearanceSection, SettingsPage, SettingsSection, type AppearanceSectionProps } from '@/components/settings-page'
import { Button, buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useFontPreference } from '@/hooks/use-font-preference'
import { PASSKEYS_URL } from '@/lib/passkeys'
import { themeCookieDomain } from '@/lib/theme-domain'
import { ALL_THEMES } from '@/lib/theme-preference'
import { supabase } from '../lib/supabase'

interface SettingsProps extends Pick<AppearanceSectionProps, 'preference' | 'onThemeChange' | 'onModeChange'> {
  email?: string
}

export default function Settings({ email, preference, onThemeChange, onModeChange }: SettingsProps) {
  const font = useFontPreference({ cookieDomain: themeCookieDomain(window.location.hostname) })
  return (
    <SettingsPage>
      <AppearanceSection
        preference={preference}
        onThemeChange={onThemeChange}
        onModeChange={onModeChange}
        themes={ALL_THEMES}
        font={font.font}
        onFontChange={font.setFont}
      />
      <SettingsSection title="Account" description={email ? <>Signed in as <span className="font-medium text-foreground">{email}</span></> : undefined}>
        <div className="flex flex-col gap-2 sm:flex-row">
          <a href={PASSKEYS_URL} className={cn(buttonVariants({ variant: 'outline' }), 'min-h-11 justify-start sm:justify-center')}>
            Manage passkeys
            <ExternalLinkIcon aria-hidden="true" />
          </a>
          <Button type="button" variant="outline" className="min-h-11 justify-start sm:justify-center" onClick={() => void supabase.auth.signOut()}>
            Sign out
          </Button>
        </div>
      </SettingsSection>
    </SettingsPage>
  )
}
