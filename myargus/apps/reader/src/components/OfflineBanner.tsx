import { WifiOffIcon } from 'lucide-react'
import { useOnlineStatus } from '../hooks/useOnlineStatus'

export default function OfflineBanner() {
  const online = useOnlineStatus()

  if (online) return null

  return (
    <div
      role="status"
      className="mb-4 flex items-center justify-center gap-2 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-center text-2xs text-warning"
    >
      <WifiOffIcon aria-hidden="true" className="size-3.5 shrink-0" />
      Offline — reading from cache
    </div>
  )
}
