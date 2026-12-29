import * as React from "react"

import {
  DEFAULT_READING_VIEW_SETTINGS,
  readReadingViewSettings,
  writeReadingViewSettings,
  type ReadingViewSettings,
} from "@/lib/reading-view"
import { readReadingTheme, setReadingTheme } from "@/lib/reading-theme-preference"
import { themeCookieDomain } from "../lib/theme-domain"

const cookieDomain = () =>
  typeof window === 'undefined' ? undefined : themeCookieDomain(window.location.hostname)

// The reading-view choices as React state, persisted on this device. The stored
// font, text size and line spacing live in `reader-reading-view`; the reading theme
// also mirrors to the registry `ds-reading-theme` preference and colours the whole
// app. An older saved reading view still restores its theme on first
// load, and a theme chosen in another app wins.
export function useReadingViewSettings() {
  const [settings, setStored] = React.useState<ReadingViewSettings>(DEFAULT_READING_VIEW_SETTINGS)

  React.useEffect(() => {
    const stored = readReadingViewSettings()
    const theme = readReadingTheme() ?? stored.theme
    setStored({ ...stored, theme })
    setReadingTheme(theme, { cookieDomain: cookieDomain() })
  }, [])

  const updateSettings = React.useCallback((next: ReadingViewSettings) => {
    setStored(next)
    writeReadingViewSettings(next)
    setReadingTheme(next.theme, { cookieDomain: cookieDomain() })
  }, [])

  return { settings, updateSettings }
}
