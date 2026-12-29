import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { supabase } from '@/lib/supabase'
import type { ModuleProps } from '../types'
import JobsPage from './JobsPage'
import { readJobsApiUrl } from './lib/roles'

// Read-only jobs review: open roles by closing date, with the full role note. It runs on the
// shell's Supabase session (the shell's singleton client, no second one) and reads workers/jobs-api.
//
// The backend base stays the jobs-api Worker's own route for now (VITE_JOBS_API_ORIGIN moves only
// its origin, for a local run). `apiBase` is the same-origin /api/jobs the thin Worker will serve
//; that ticket flips the line below to `apiBase` and drops the env variable.
export default function JobsModule({ session }: ModuleProps) {
  const apiUrl = readJobsApiUrl(import.meta.env.VITE_JOBS_API_ORIGIN)
  // The module's own path, from wherever the shell mounted it: the location minus the part the
  // shell's `/<path>/*` route matched with the splat. No path is written here.
  const { pathname } = useLocation()
  const { '*': inside = '' } = useParams()
  const root = pathname.slice(0, pathname.length - inside.length).replace(/\/+$/, '')

  return (
    <Routes>
      <Route index element={<JobsPage session={session} apiUrl={apiUrl} onSignOut={() => void supabase.auth.signOut({ scope: 'local' })} />} />
      <Route path="*" element={<Navigate to={root} replace />} />
    </Routes>
  )
}
