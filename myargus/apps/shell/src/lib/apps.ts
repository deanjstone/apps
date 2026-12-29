import { switcherApps } from '@/lib/links'

export interface AppEntry {
  id: string
  name: string
  href: string
  description: string
}

const registryApps = switcherApps('shell')

const toEntry = ({ id, name, href, description }: (typeof registryApps)[number]): AppEntry => ({
  id,
  name,
  href,
  description: description ?? '',
})

// The shell's own entry stays a router path, so the switcher navigates in app.
export const SHELL_APP: AppEntry = {
  ...toEntry(registryApps.find(({ current }) => current)!),
  href: '/',
}

// Apps with their own page or deploy. The app switcher lists these.
export const OTHER_APPS: AppEntry[] = registryApps.filter(({ current }) => !current).map(toEntry)

export const SWITCHER_APPS: AppEntry[] = registryApps.map((app) => (app.current ? SHELL_APP : toEntry(app)))
