import type { ChatNode, Cluster, Entity, GraphEdge } from '../modules/knowledge/types'

// Fixture data for the knowledge module in the shell's dev-only harness (vite.harness.config.ts).
// Embeddings come from fakeEmbed, so search ranking is real cosine similarity
// over these texts rather than a hard-coded order.

const DIMENSIONS = 64

export function fakeEmbed(text: string): number[] {
  const vector = new Array<number>(DIMENSIONS).fill(0)
  for (const word of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    let hash = 0
    for (const char of word) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
    vector[hash % DIMENSIONS] += 1
  }
  const norm = Math.hypot(...vector) || 1
  return vector.map(v => v / norm)
}

function node(id: string, source: string, title: string, date: string, text: string): ChatNode {
  return { id, title, date, source, summary: text, tags: [], embedding: fakeEmbed(`${title} ${text}`) }
}

/** ?clusters=many adds ten more clusters, enough to run through the whole colour palette. */
export const MANY_CLUSTERS = new URLSearchParams(window.location.search).get('clusters') === 'many'

const BASE_CHATS: ChatNode[] = [
  node('claude:secrets', 'claude', 'Rotating Bitwarden secrets for deploys', '2026-10-01', 'bitwarden secrets deploy rotate token'),
  node('claude:passkeys', 'claude', 'Passkey sign-in on subdomains', '2026-09-28', 'passkey webauthn subdomain sign-in rp id'),
  node('chatgpt:tokens', 'chatgpt', 'Storing API tokens safely', '2026-09-20', 'bitwarden secrets token storage api'),
  node('chatgpt:pglite', 'chatgpt', 'PGlite in a web worker', '2026-09-15', 'pglite worker opfs database browser'),
  node('claude:graph', 'claude', 'Cytoscape layout tuning', '2026-09-10', 'cytoscape graph layout cose nodes edges'),
  {
    ...node('memory:fact_bitwarden', 'memory', 'fact_bitwarden', '2026-10-06', 'bitwarden secrets source of truth every credential'),
    metadata: { key: 'fact_bitwarden', type: 'fact' },
  },
  {
    ...node('memory:pattern_pglite_worker', 'memory', 'pattern_pglite_worker', '2026-10-02', 'pglite worker opfs pattern database'),
    metadata: { key: 'pattern_pglite_worker', type: 'pattern' },
  },
]

const EXTRA_CLUSTER_COUNT = 10
const EXTRA_TOPICS = ['garden', 'budget', 'travel', 'recipes', 'fitness', 'music', 'books', 'cars', 'photos', 'taxes']

const EXTRA_CHATS: ChatNode[] = MANY_CLUSTERS
  ? EXTRA_TOPICS.flatMap(topic => [
      node(`claude:${topic}-1`, 'claude', `Planning the ${topic}`, '2026-08-10', `${topic} plan notes ideas`),
      node(`chatgpt:${topic}-2`, 'chatgpt', `More on ${topic}`, '2026-08-09', `${topic} follow up questions`),
    ])
  : []

export const FIXTURE_CHATS: ChatNode[] = [...BASE_CHATS, ...EXTRA_CHATS]

function similar(fromId: string, toId: string, weight: number): GraphEdge {
  return { fromId, toId, edgeType: 'similar', weight }
}

const EXTRA_EDGES: Array<{ chatId: string; edges: GraphEdge[] }> = EXTRA_TOPICS.slice(0, MANY_CLUSTERS ? EXTRA_CLUSTER_COUNT : 0).map(topic => ({
  chatId: `claude:${topic}-1`,
  edges: [similar(`claude:${topic}-1`, `chatgpt:${topic}-2`, 0.8)],
}))

/** ?edges=none seeds no links between chats, the state the phone graph lists instead of drawing. */
const NO_EDGES = new URLSearchParams(window.location.search).get('edges') === 'none'

export const FIXTURE_EDGES: Array<{ chatId: string; edges: GraphEdge[] }> = NO_EDGES ? [] : [
  ...EXTRA_EDGES,
  { chatId: 'claude:secrets', edges: [similar('claude:secrets', 'chatgpt:tokens', 0.88), similar('claude:secrets', 'claude:passkeys', 0.74)] },
  { chatId: 'chatgpt:pglite', edges: [similar('chatgpt:pglite', 'claude:graph', 0.72)] },
  {
    chatId: 'memory:fact_bitwarden',
    edges: [similar('memory:fact_bitwarden', 'claude:secrets', 0.91), similar('memory:fact_bitwarden', 'chatgpt:tokens', 0.83)],
  },
  { chatId: 'memory:pattern_pglite_worker', edges: [similar('memory:pattern_pglite_worker', 'chatgpt:pglite', 0.86)] },
]

const EXTRA_CLUSTERS: Cluster[] = EXTRA_TOPICS.slice(0, MANY_CLUSTERS ? EXTRA_CLUSTER_COUNT : 0).map(topic => ({
  id: `harness-${topic}`,
  label: topic,
  chatIds: [`claude:${topic}-1`, `chatgpt:${topic}-2`],
}))

export const FIXTURE_CLUSTERS: Cluster[] = [
  { id: 'harness-secrets', label: 'secrets', chatIds: ['claude:secrets', 'chatgpt:tokens', 'claude:passkeys', 'memory:fact_bitwarden'] },
  { id: 'harness-browser', label: 'browser', chatIds: ['chatgpt:pglite', 'claude:graph', 'memory:pattern_pglite_worker'] },
  ...EXTRA_CLUSTERS,
]

export const FIXTURE_ENTITIES: Entity[] = [
  { id: 'e-bitwarden', label: 'Bitwarden', type: 'TECH', aliases: ['bw'] },
  { id: 'e-pglite', label: 'PGlite', type: 'TECH', aliases: [] },
  { id: 'e-argus', label: 'Argus', type: 'PROJECT', aliases: ['privaterepo'] },
  { id: 'e-anthropic', label: 'Anthropic', type: 'ORG', aliases: [] },
  { id: 'e-local-city', label: 'Example City', type: 'LOC', aliases: [] },
  { id: 'e-sam', label: 'Sam', type: 'PER', aliases: [] },
]

/** Which entities each fixture chat mentions, for the entity pages. */
export const FIXTURE_CHAT_ENTITIES: Array<{ chatId: string; entityIds: string[] }> = [
  { chatId: 'claude:secrets', entityIds: ['e-bitwarden', 'e-argus', 'e-sam'] },
  { chatId: 'chatgpt:tokens', entityIds: ['e-bitwarden'] },
  { chatId: 'chatgpt:pglite', entityIds: ['e-pglite', 'e-argus'] },
  { chatId: 'claude:passkeys', entityIds: ['e-anthropic', 'e-local-city'] },
]

/** Origin the harness configures for agent-memory; Playwright intercepts it. */
export const HARNESS_MEMORY_MCP_URL = 'https://agent-memory.harness.test'
