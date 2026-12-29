import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import type { ModuleProps } from '../types'
import ChatDetail from './pages/ChatDetail'
import EntityIndexPage from './pages/EntityIndexPage'
import EntityPage from './pages/EntityPage'
import LiveNoteDetail from './pages/LiveNoteDetail'
import LiveNotesPage from './pages/LiveNotesPage'
import SearchView from './pages/SearchView'
import SettingsView from './pages/SettingsView'
import KnowledgeLayout from './components/KnowledgeLayout'
import OfflineBanner from './components/OfflineBanner'
import { useKnowledgeSync } from './hooks/useKnowledgeSync'
import { ModuleBaseProvider, moduleBase } from './lib/module-base'

// Semantic search and a knowledge graph over AI chat exports. The index lives in the browser
// (PGlite, in OPFS under the shell's origin, and IndexedDB) and syncs with Supabase through the
// shell's one client; nothing here calls a backend of its own, so `apiBase` goes unused.
export default function KnowledgeModule({ session }: ModuleProps) {
  useKnowledgeSync(session)
  // The module's own path, from wherever the shell mounted it: no path is written here.
  const { pathname } = useLocation()
  const { '*': inside } = useParams()
  const root = moduleBase(pathname, inside)

  return (
    <ModuleBaseProvider value={root}>
      <OfflineBanner />
      <Routes>
        <Route element={<KnowledgeLayout />}>
          <Route index element={<SearchView session={session} />} />
          <Route path="chat/:id" element={<ChatDetail />} />
          <Route path="entity/:id" element={<EntityPage />} />
          <Route path="entities" element={<EntityIndexPage />} />
          <Route path="live-notes" element={<LiveNotesPage />} />
          <Route path="live-notes/:id" element={<LiveNoteDetail />} />
          <Route path="settings" element={<SettingsView session={session} />} />
          <Route path="*" element={<Navigate to={root} replace />} />
        </Route>
      </Routes>
    </ModuleBaseProvider>
  )
}
