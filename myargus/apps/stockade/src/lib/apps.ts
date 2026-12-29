import { switcherApps } from '@/lib/links'

export interface AppEntry {
  id: string
  name: string
  href: string
  description: string
}

// Stockade lives on its own origin, so every app in the switcher is an absolute link from
// the links registry, and the ones the myargus shell serves under paths are full page loads.
export const SWITCHER_APPS: AppEntry[] = switcherApps('stockade').map(({ id, name, href, description }) => ({
  id,
  name,
  href,
  description: description ?? '',
}))

export const STOCKADE_APP: AppEntry = SWITCHER_APPS.find(({ id }) => id === 'stockade')!
