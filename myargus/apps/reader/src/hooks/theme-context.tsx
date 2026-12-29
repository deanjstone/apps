import { createContext, use } from 'react'
import { useThemePreference } from '@/hooks/use-theme-preference'
import { themeCookieDomain } from '../lib/theme-domain'

type ThemeValue = ReturnType<typeof useThemePreference>

const ThemeContext = createContext<ThemeValue | null>(null)

// One theme choice for the whole app, so the app switcher in the shell frame and the
// Appearance section on the settings page stay in step when either changes it.
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const theme = useThemePreference({ cookieDomain: themeCookieDomain(window.location.hostname) })
  return <ThemeContext value={theme}>{children}</ThemeContext>
}

export function useTheme(): ThemeValue {
  const theme = use(ThemeContext)
  if (!theme) throw new Error('useTheme needs a ThemeProvider')
  return theme
}
