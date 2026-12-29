export interface AppEntry {
  id: string
  name: string
  href: string
  description: string
}

// The web apps the app switcher lists, the current one included. A deployment lists its own apps here.
export const APPS: AppEntry[] = [
  { id: 'mail', name: 'Mail', href: 'https://mail.example.com', description: 'The shared agent inbox' },
]
