import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { NewspaperIcon, UnplugIcon } from 'lucide-react'
import { EmptyPage } from '@/components/empty-page'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { appUrl } from '@/lib/links'
import { DayList } from './components/DayList'
import { BriefingView } from './components/BriefingView'
import { ErrorNotice, Loading } from './components/Notice'
import {
  correctMemory,
  getBriefing,
  getLatestBriefing,
  listBriefings,
  type Briefing,
  type BriefingSummary,
  type BriefingsResult,
  type CorrectionRequest,
} from './lib/briefings'

interface AppProps {
  /** The briefings API base URL, or null when the build has none. */
  apiUrl: string | null
  fetchImpl?: typeof fetch
}

// The day shown is the `?date=` query, so a link to a day, the browser's back button and the old
// /briefings/?date=… address all open the same page.
export default function BriefingsPage({ apiUrl, fetchImpl = fetch }: AppProps) {
  const [searchParams, setSearchParams] = useSearchParams()
  const date = searchParams.get('date')
  const [days, setDays] = useState<BriefingsResult<BriefingSummary[]> | null>(null)
  const [briefing, setBriefing] = useState<BriefingsResult<Briefing> | null>(null)
  // On a phone the briefing and the 14-day list share one column; this picks which shows.
  const [view, setView] = useState<'briefing' | 'days'>('briefing')
  const latestLoad = useRef(0)

  const loadDay = useCallback(
    async (day: string | null) => {
      if (apiUrl === null) return
      const load = ++latestLoad.current
      setBriefing(null)
      const result = await (day ? getBriefing(apiUrl, day, fetchImpl) : getLatestBriefing(apiUrl, fetchImpl))
      if (load === latestLoad.current) setBriefing(result)
    },
    [apiUrl, fetchImpl]
  )

  useEffect(() => {
    if (apiUrl === null) return
    void listBriefings(apiUrl, fetchImpl).then(setDays)
  }, [apiUrl, fetchImpl])

  useEffect(() => {
    void loadDay(date)
  }, [date, loadDay])

  const selectDay = (selected: string) => {
    setView('briefing')
    setSearchParams({ date: selected })
  }

  const decide = async (request: CorrectionRequest): Promise<string | null> => {
    if (apiUrl === null || !briefing?.ok) return 'The briefing is not loaded.'
    const { date: briefingDate } = briefing.data
    const before = briefing.data.memories.find((memory) => memory.memory_id === request.memory_id)?.state ?? 'pending'
    setMemoryState(request.memory_id, request.action)
    const result = await correctMemory(apiUrl, briefingDate, request, fetchImpl)
    if (result.ok) return null
    setMemoryState(request.memory_id, before)
    return result.error.message
  }

  function setMemoryState(memoryId: string, state: Briefing['memories'][number]['state']) {
    setBriefing((current) =>
      current?.ok
        ? {
            ok: true,
            data: {
              ...current.data,
              memories: current.data.memories.map((memory) => (memory.memory_id === memoryId ? { ...memory, state } : memory)),
            },
          }
        : current
    )
  }

  const apiOrigin = apiUrl === null ? null : new URL(apiUrl).origin
  const empty = days?.ok === true && days.data.length === 0
  const open = briefing?.ok ? briefing.data : null

  return (
    <>
      {apiUrl === null ? (
        <>
          <h1 className="sr-only">Briefings</h1>
          <EmptyPage
            icon={<UnplugIcon />}
            title="Briefings API not configured"
            description={
              <>
                This build has no <code className="font-mono">VITE_BRIEFINGS_API_URL</code>, so there is nowhere to read briefings from. Set it
                to the ops hub's browser API (for example <code className="font-mono">{`${appUrl('ops')}api`}</code>) and rebuild.
              </>
            }
          />
        </>
      ) : empty ? (
        <>
          <h1 className="sr-only">Briefings</h1>
          <EmptyPage
            icon={<NewspaperIcon />}
            title="No briefings yet"
            description="The nightly run publishes one a day, and the hub keeps the last 14."
          />
        </>
      ) : (
        <div className="grid gap-6 md:grid-cols-[1fr_14rem] md:gap-10" data-view={view}>
          <ToggleGroup
            aria-label="View"
            variant="outline"
            spacing={0}
            value={[view]}
            onValueChange={(value) => {
              const next = value[0] as 'briefing' | 'days' | undefined
              if (next) setView(next)
            }}
            className="w-full md:hidden md:col-span-2"
          >
            <ToggleGroupItem value="briefing" className="min-h-11 flex-1">
              Briefing
            </ToggleGroupItem>
            <ToggleGroupItem value="days" className="min-h-11 flex-1">
              Days
            </ToggleGroupItem>
          </ToggleGroup>

          <div className={`min-w-0 space-y-8${view === 'days' ? ' max-md:hidden' : ''}`}>
            {briefing === null && <Loading label="Loading briefing…" />}
            {briefing && !briefing.ok && <ErrorNotice error={briefing.error} apiOrigin={apiOrigin} />}
            {days && !days.ok && !(briefing && !briefing.ok) && <ErrorNotice error={days.error} apiOrigin={apiOrigin} />}
            {open && <BriefingView briefing={open} onDecide={decide} />}
          </div>

          <aside className={`md:order-last${view === 'briefing' ? ' max-md:hidden' : ''}`}>
            {days === null && <Loading label="Loading days…" />}
            {days?.ok && (
              <DayList
                days={days.data}
                selected={open?.date ?? null}
                onSelect={selectDay}
              />
            )}
          </aside>
        </div>
      )}
    </>
  )
}
