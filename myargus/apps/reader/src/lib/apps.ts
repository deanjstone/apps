import { switcherApps } from '@/lib/links'

export interface AppEntry {
  id: string
  name: string
  href: string
  description: string
}

// Every app the switcher lists, from the links registry. The reader's own entry is a path,
// so its router navigates in app; the others are full page loads.
export const SWITCHER_APPS: AppEntry[] = switcherApps('reader').map(({ id, name, href, description, current }) => ({
  id,
  name,
  href: current ? new URL(href).pathname : href,
  description: description ?? '',
}))

export const READER_APP: AppEntry = SWITCHER_APPS.find(({ id }) => id === 'reader')!
