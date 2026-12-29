import { Navigate, Route, Routes } from 'react-router-dom'
import BriefingsPage from './BriefingsPage'
import { BRIEFINGS_API_URL } from './lib/briefings'

// The briefings module of the shell (edge/modules.yaml, /briefings). The page is one screen: the
// day is the `?date=` query, so the old /briefings/ and /briefings/?date=… addresses land here
// and any other path under it goes back to the module root.
//
// The hub's briefings API is still read from the build-time VITE_BRIEFINGS_API_URL, a host of
// the ops hub, so `ModuleProps.apiBase` (`/api/briefings`) is not used yet: the thin Worker of
// issue serves that path, and the switch is this one prop.
export default function BriefingsModule() {
  return (
    <Routes>
      <Route index element={<BriefingsPage apiUrl={BRIEFINGS_API_URL} />} />
      <Route path="*" element={<Navigate to=".." relative="route" replace />} />
    </Routes>
  )
}
