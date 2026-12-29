import { useRef, useState, useCallback } from 'react'
import { unzipSync, strFromU8 } from 'fflate'
import type { IngestProgress } from '../types'
import { indexFile } from '../ingest/indexer'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

interface Props {
  onComplete: (result: { indexed: number; skipped: number }) => void
}

type State = 'idle' | 'dragging' | 'processing' | 'done' | 'error'

const STAGE_LABEL: Record<IngestProgress['stage'], string> = {
  parse:   'Parsing',
  chunk:   'Chunking',
  embed:   'Embedding',
  ner:     'Extracting entities',
  store:   'Storing',
  edges:   'Building graph edges',
  cluster: 'Clustering',
  done:    'Complete',
}

export default function IngestDropzone({ onComplete }: Props) {
  const [state, setState] = useState<State>('idle')
  const [progress, setProgress] = useState<IngestProgress | null>(null)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const processFiles = useCallback(async (files: File[]) => {
    setState('processing')
    setError(null)
    let totalIndexed = 0
    let totalSkipped = 0

    for (const file of files) {
      try {
        let filename = file.name
        let content: string

        if (file.name.endsWith('.zip')) {
          const buffer = await file.arrayBuffer()
          const unzipped = unzipSync(new Uint8Array(buffer))
          const entry = unzipped['conversations.json']
          if (!entry) throw new Error('No conversations.json found in Claude export zip')
          content = strFromU8(entry)
          filename = 'claude-export.json'
        } else {
          content = await file.text()
        }

        const result = await indexFile(filename, content, setProgress)
        totalIndexed += result.indexed
        totalSkipped += result.skipped
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
        setState('error')
        return
      }
    }

    setState('done')
    onComplete({ indexed: totalIndexed, skipped: totalSkipped })
  }, [onComplete])

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setState('idle')
    const files = Array.from(e.dataTransfer.files).filter(f =>
      f.name.endsWith('.md') || f.name.endsWith('.json') || f.name.endsWith('.zip')
    )
    if (files.length > 0) void processFiles(files)
  }, [processFiles])

  const onDragOver = (e: React.DragEvent) => { e.preventDefault(); setState('dragging') }
  const onDragLeave = () => setState(s => s === 'dragging' ? 'idle' : s)
  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? [])
    if (files.length > 0) void processFiles(files)
    e.target.value = ''
  }

  if (state === 'processing') {
    const stage = progress?.stage
    const chatIndex = progress?.chatIndex ?? 0
    const chatTotal = progress?.chatTotal ?? 0
    const label = progress?.label ?? ''
    const pct = chatTotal > 0 ? Math.round((chatIndex / chatTotal) * 100) : 0
    return (
      <Card>
        <CardContent className="p-8 text-center">
          <p className="text-primary text-sm font-medium mb-1">{stage ? STAGE_LABEL[stage] : 'Loading…'}</p>
          <p className="text-muted-foreground text-2xs mb-4 truncate max-w-xs mx-auto">{label}</p>
          <div className="w-full bg-muted rounded-full h-1">
            <div
              className="bg-primary h-1 rounded-full transition-all duration-300"
              style={{ width: `${Math.max(2, pct)}%` }}
            />
          </div>
          {chatTotal > 1 && (
            <p className="mt-2 text-muted-foreground text-2xs">{chatIndex} / {chatTotal}</p>
          )}
        </CardContent>
      </Card>
    )
  }

  if (state === 'error') {
    return (
      <Card className="border-destructive/40">
        <CardContent className="p-8 text-center">
          <p className="text-destructive text-sm mb-2">Ingest failed</p>
          <p className="text-muted-foreground text-2xs mb-4 break-words">{error}</p>
          <Button variant="ghost" size="sm" onClick={() => setState('idle')}>
            Try again
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <div
      onDrop={onDrop}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onClick={() => inputRef.current?.click()}
      className={`border-2 border-dashed rounded-xl p-10 text-center cursor-pointer transition-colors select-none ${
        state === 'dragging'
          ? 'border-primary bg-primary/10'
          : 'border-border hover:border-muted-foreground/40'
      }`}
    >
      <Input
        ref={inputRef}
        type="file"
        accept=".md,.json,.zip"
        multiple
        className="hidden"
        onChange={onFileChange}
      />
      <p className="text-muted-foreground text-sm">
        {state === 'dragging' ? 'Drop to ingest' : 'Drop export files here, or click to browse'}
      </p>
      <p className="text-muted-foreground/70 text-2xs mt-2">
        .zip — Claude export &nbsp;·&nbsp; .json — ChatGPT conversations.json
      </p>
    </div>
  )
}
