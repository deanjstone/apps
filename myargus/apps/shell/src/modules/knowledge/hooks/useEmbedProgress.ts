import { useEffect, useState } from 'react'
import { embedClient } from '../lib/embed-client'

export interface EmbedProgress {
  name: string
  loaded: number
  total: number
}

export function useEmbedProgress(): EmbedProgress | null {
  const [progress, setProgress] = useState<EmbedProgress | null>(
    embedClient.latestProgress
  )

  useEffect(() => {
    embedClient.onProgress = (name, loaded, total) => {
      setProgress({ name, loaded, total })
    }
    return () => { embedClient.onProgress = null }
  }, [])

  return progress
}
