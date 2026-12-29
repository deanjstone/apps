import { useEffect, useState } from 'react'
import { PackageIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[]
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
  prompt(): Promise<void>
}

declare global {
  interface WindowEventMap {
    beforeinstallprompt: BeforeInstallPromptEvent
  }
}

const DISMISSED_KEY = 'pwa-prompt-dismissed'

export default function InstallPrompt() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null)

  useEffect(() => {
    // Read at subscribe time rather than in a state initialiser: the flag is
    // written by this component, so an early return in render would leave the
    // listeners attached for the rest of the session.
    if (localStorage.getItem(DISMISSED_KEY)) return

    function onBeforeInstallPrompt(e: BeforeInstallPromptEvent) {
      e.preventDefault()
      setDeferred(e)
    }
    function onInstalled() {
      setDeferred(null)
    }

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  if (!deferred) return null

  async function handleInstall() {
    const prompt = deferred
    if (!prompt) return
    setDeferred(null)
    try {
      await prompt.prompt()
      await prompt.userChoice
    } catch {
      // The prompt can only be shown once; a rejection here just means the
      // banner is spent, which dismissing already reflects.
    }
  }

  function handleDismiss() {
    localStorage.setItem(DISMISSED_KEY, '1')
    setDeferred(null)
  }

  // A banner at the top of the page content: it takes its place in the flow rather than floating
  // over the shell's tab bar, and scrolls away with the page.
  return (
    <div
      role="region"
      aria-label="Install Stockade"
      className="mb-4 flex items-center justify-between gap-4 rounded-xl border border-border bg-card px-4 py-3 text-foreground"
    >
      <span className="flex items-center gap-2 text-sm">
        <PackageIcon aria-hidden="true" className="size-4 shrink-0 text-primary" />
        Install Stockade for quick access
      </span>
      <div className="flex shrink-0 items-center gap-2">
        <Button type="button" size="sm" onClick={handleInstall}>
          Install
        </Button>
        <Button type="button" variant="ghost" size="icon-sm" onClick={handleDismiss} aria-label="Dismiss install prompt">
          <XIcon />
        </Button>
      </div>
    </div>
  )
}
