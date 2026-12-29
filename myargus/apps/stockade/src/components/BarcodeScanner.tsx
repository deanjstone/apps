import { useEffect, useRef, useState } from 'react'
import type { IScannerControls } from '@zxing/browser'
import { Button } from '@/components/ui/button'

interface BarcodeScannerProps {
  onScan: (barcode: string) => void
  onCancel: () => void
}

const LIBRARY_LOAD_ERROR = "Couldn't load the scanner. Reload the page and try again."

// Full-screen camera modal. Resolves a scan through onScan, or onCancel if the
// user backs out. The barcode library is loaded on demand so it stays out of the
// main chunk that every page parses.
export default function BarcodeScanner({ onScan, onCancel }: BarcodeScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const video = videoRef.current
    if (!video) return

    // The library resolves asynchronously, and so does the camera. If the effect
    // is torn down before either does, nothing may start (or must be stopped on
    // arrival): the vanilla version leaked the camera when cancelled quickly.
    let cancelled = false
    let controls: IScannerControls | null = null

    const startScanner = async () => {
      let zxing: typeof import('@zxing/browser')
      try {
        zxing = await import('@zxing/browser')
      } catch {
        if (!cancelled) setError(LIBRARY_LOAD_ERROR)
        return
      }
      if (cancelled) return

      const reader = new zxing.BrowserMultiFormatReader()
      try {
        const started = await reader.decodeFromVideoDevice(undefined, video, (result) => {
          if (result && !cancelled) {
            cancelled = true
            controls?.stop()
            onScan(result.getText())
          }
        })
        controls = started
        if (cancelled) started.stop()
      } catch (err: unknown) {
        if (cancelled) return
        setError(
          err instanceof Error && err.name === 'NotAllowedError'
            ? 'Camera permission denied. Allow camera access and try again.'
            : 'Unable to start the camera scanner. Please try again.',
        )
      }
    }

    void startScanner()

    return () => {
      cancelled = true
      controls?.stop()
    }
  }, [onScan])

  // Focus mode: the camera fills the screen, behind the notch and the home indicator (a background
  // may bleed into the curves), and the one control sits in the top-right corner, clear of them.
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Scan a barcode"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-background"
    >
      {error ? (
        <p className="max-w-sm px-edge text-center text-foreground">{error}</p>
      ) : (
        <video ref={videoRef} playsInline className="h-full w-full object-cover" />
      )}
      <Button
        type="button"
        size="lg"
        variant="secondary"
        onClick={onCancel}
        className="absolute top-[max(1rem,var(--safe-t))] right-[max(1rem,var(--safe-r))] min-h-11 px-6 shadow-lg"
      >
        {error ? 'Close' : 'Cancel'}
      </Button>
    </div>
  )
}
