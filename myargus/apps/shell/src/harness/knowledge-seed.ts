import { putChatEntities, putClusters, putEntities, putGraphEdges } from '../modules/knowledge/lib/idb'
import { setMemoryMcpToken, setMemoryMcpUrl } from '../modules/knowledge/lib/settings'
import {
  FIXTURE_CHAT_ENTITIES,
  FIXTURE_CLUSTERS,
  FIXTURE_EDGES,
  FIXTURE_ENTITIES,
  HARNESS_MEMORY_MCP_URL,
} from './knowledge-fixtures'

// Seeds the knowledge module's IndexedDB stores with the fixtures and configures agent-memory, before
// the module's pages first read them: the fake db-client imports this file, and the module awaits
// that import. Dev-only, never part of `vite build`.
//
// ?memory=on configures agent-memory at HARNESS_MEMORY_MCP_URL (intercept it in the browser test);
// anything else leaves agent-memory disabled.
const memoryOn = new URLSearchParams(window.location.search).get('memory') === 'on'
setMemoryMcpUrl(memoryOn ? HARNESS_MEMORY_MCP_URL : '')
setMemoryMcpToken(memoryOn ? 'harness-token' : '')

for (const { chatId, edges } of FIXTURE_EDGES) await putGraphEdges(chatId, edges)
await putClusters(FIXTURE_CLUSTERS)
await putEntities(FIXTURE_ENTITIES)
for (const { chatId, entityIds } of FIXTURE_CHAT_ENTITIES) await putChatEntities(chatId, entityIds)
