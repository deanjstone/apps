import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BriefcaseBusinessIcon, MousePointerClickIcon, RefreshCwIcon } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { Button } from '@/components/ui/button'
import { EmptyPage } from '@/components/empty-page'
import { PageHeader } from '@/components/page-header'
import { RoleDetailPane } from './components/RoleDetail'
import { ErrorNotice, Loading } from './components/Notice'
import { RolesTable } from './components/RolesTable'
import { formatDay } from './lib/dates'
import { defaultSort, openRoles, sortRoles, todayInZone, toggleSort, type SortKey, type SortState } from './lib/role-view'
import { getRole, listRoles, type JobsResult, type RoleDetail, type RoleList } from './lib/roles'

interface JobsPageProps {
  session: Session
  apiUrl: string
  onSignOut: () => void
  fetchImpl?: typeof fetch
  now?: () => Date
}

// The role being read is the `?role=` query, so a role has a link of its own.
export default function JobsPage({ session, apiUrl, onSignOut, fetchImpl = fetch, now = () => new Date() }: JobsPageProps) {
  const [list, setList] = useState<JobsResult<RoleList> | null>(null)
  const [detail, setDetail] = useState<JobsResult<RoleDetail> | null>(null)
  const [searchParams, setSearchParams] = useSearchParams()
  const selectedId = searchParams.get('role')
  const [sort, setSort] = useState<SortState>(defaultSort)
  const token = useRef(session.access_token)
  token.current = session.access_token
  const latestDetail = useRef(0)
  const detailPane = useRef<HTMLDivElement>(null)

  const loadList = useCallback(async () => {
    setList(null)
    setList(await listRoles(apiUrl, token.current, fetchImpl))
  }, [apiUrl, fetchImpl])

  const loadDetail = useCallback(
    async (id: string) => {
      const load = ++latestDetail.current
      setDetail(null)
      const result = await getRole(apiUrl, token.current, id, fetchImpl)
      if (load === latestDetail.current) setDetail(result)
    },
    [apiUrl, fetchImpl]
  )

  useEffect(() => {
    void loadList()
  }, [loadList])

  useEffect(() => {
    if (selectedId) void loadDetail(selectedId)
  }, [selectedId, loadDetail])

  const select = (id: string) => {
    setSearchParams({ role: id })
    detailPane.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
  }

  const today = todayInZone(now())
  const rows = useMemo(() => (list?.ok ? sortRoles(openRoles(list.data.roles, today), sort) : []), [list, today, sort])
  const summary = rows.find((role) => role.id === selectedId) ?? null
  const empty = list?.ok === true && rows.length === 0

  const description = list?.ok
    ? `${rows.length} open ${rows.length === 1 ? 'role' : 'roles'} · listed as of ${formatDay(list.data.asOf, true)}`
    : 'Job roles from the daily discovery run, by closing date.'

  return (
    <div className="space-y-6">
      <PageHeader
        title="Open roles"
        description={description}
        actions={
          <Button variant="outline" onClick={() => void loadList()} disabled={list === null}>
            <RefreshCwIcon data-icon="inline-start" />
            Refresh
          </Button>
        }
      />

      {list === null && <Loading label="Loading roles…" />}
      {list && !list.ok && <ErrorNotice title="Couldn't load roles" error={list.error} onRetry={() => void loadList()} onSignOut={onSignOut} />}
      {empty && (
        <EmptyPage
          icon={<BriefcaseBusinessIcon />}
          title="No open roles"
          description="Nothing in the database is still open. The daily discovery run adds new roles as they are found."
          className="min-h-[30dvh]"
        />
      )}
      {list?.ok && !empty && (
        <div className="grid gap-6 2xl:grid-cols-[minmax(0,1fr)_28rem]">
          <div className="min-w-0 rounded-lg border border-border bg-card">
            <RolesTable roles={rows} today={today} sort={sort} selectedId={selectedId} onSort={(key: SortKey) => setSort(toggleSort(sort, key))} onSelect={select} />
          </div>
          <div ref={detailPane} className="min-w-0 2xl:sticky 2xl:top-20 2xl:self-start">
            {selectedId ? (
              <RoleDetailPane summary={summary} detail={detail} today={today} onRetry={() => void loadDetail(selectedId)} onSignOut={onSignOut} />
            ) : (
              <EmptyPage
                icon={<MousePointerClickIcon />}
                title="Pick a role"
                description="Choose a role to read its full note."
                className="min-h-[20dvh]"
                action={
                  rows.length > 0 ? (
                    <Button variant="outline" onClick={() => select(rows[0].id)}>
                      Open the first role
                    </Button>
                  ) : undefined
                }
              />
            )}
          </div>
        </div>
      )}
    </div>
  )
}
