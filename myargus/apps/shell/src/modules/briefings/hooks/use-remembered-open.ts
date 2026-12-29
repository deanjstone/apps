import { useState } from 'react'

// Which accordion sections are open, remembered per section on this device. A section with no
// stored choice follows its default, so a section that needs action opens itself and one the
// owner closed stays closed. Storage can be missing or throw (a private window, blocked site
// data); the page then keeps the choice for the visit only.

const PREFIX = 'briefings:open:'

export function readOpenChoice(id: string): boolean | null {
  try {
    const stored = window.localStorage.getItem(`${PREFIX}${id}`)
    return stored === '1' ? true : stored === '0' ? false : null
  } catch {
    return null
  }
}

function writeOpenChoice(id: string, open: boolean): void {
  try {
    window.localStorage.setItem(`${PREFIX}${id}`, open ? '1' : '0')
  } catch {
    // Storage is unavailable: the choice lives in memory for this visit.
  }
}

export interface RememberedOpen {
  /** The ids that are open now. */
  open: string[]
  /** The accordion's change handler: stores each id whose state changed. */
  onValueChange: (next: string[]) => void
  /** Open one id and remember it, for a jump link to a closed section. */
  reveal: (id: string) => void
}

export function useRememberedOpen(defaults: Record<string, boolean>): RememberedOpen {
  const [session, setSession] = useState<Record<string, boolean>>({})
  const isOpen = (id: string) => session[id] ?? readOpenChoice(id) ?? defaults[id] ?? false
  const ids = Object.keys(defaults)
  const open = ids.filter(isOpen)

  const onValueChange = (next: string[]) => {
    const changes: Record<string, boolean> = {}
    for (const id of ids) {
      const wanted = next.includes(id)
      if (wanted !== isOpen(id)) {
        changes[id] = wanted
        writeOpenChoice(id, wanted)
      }
    }
    if (Object.keys(changes).length > 0) setSession((current) => ({ ...current, ...changes }))
  }

  const reveal = (id: string) => {
    if (isOpen(id)) return
    writeOpenChoice(id, true)
    setSession((current) => ({ ...current, [id]: true }))
  }

  return { open, onValueChange, reveal }
}
