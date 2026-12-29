// An in-memory copy of the ops hub's briefings routes (example-owner/private-repo apps/privaterepo
// src/briefings/routes.ts), served under /api like the hub's Access-gated browser
// API, for briefings-check.mjs. The hub's Access check is replaced by nothing: this is a local
// stand-in for the contract, never the hub. It also sends CORS with credentials, which the
// real hub must do for the shell origin to call the ops hub (see docs/gotchas.md).
//   node apps/shell/harness/briefings-fake-hub.mjs [port]
import { createServer } from 'node:http'

const PORT = Number(process.argv[2] ?? process.env.FAKE_HUB_PORT ?? 4180)
const ALLOWED_ORIGINS = new Set(['http://localhost:5175', 'http://127.0.0.1:5175'])

const seedDay = (date, overrides = {}) => ({
  date,
  ops: [],
  news: '',
  memories: [],
  created_at: `${date}T19:30:00.000Z`,
  updated_at: `${date}T19:30:00.000Z`,
  ...overrides,
})

function seed() {
  return [
    seedDay('2026-10-22', {
      ops: [
        { section: 'memories', title: 'x_example_000000.md: moved to SOURCES/x_example_000000.md', url: null, detail: null },
        { section: 'issues-filed', title: 'issue Tidy the inbox capture hook', url: 'https://github.com/example-owner/private-repo/issues/1', detail: 'wave:later · mode:afk' },
        { section: 'issues-filed', title: 'issue Retire the standalone knowledge project', url: 'https://github.com/deanjstone/apps/issues/1', detail: 'wave:later · mode:hitl' },
        ...[481, 452, 482, 7, 9, 21, 23, 3, 4, 5, 13].map((number, index) => ({
          section: 'issues-mirrored',
          title: `${['context', 'context', 'context', 'email', 'email', 'agent-memory', 'agent-memory', 'research', 'research', 'research', 'example-mcp'][index]}#${number}`,
          url: 'https://github.com/example-owner/private-repo/issues/1',
          detail: `create: ISSUES/2026-10-21_issue_${['context', 'context', 'context', 'email', 'email', 'agent-memory', 'agent-memory', 'research', 'research', 'research', 'example-mcp'][index]}-${number}_fix-the-thing-number-${number}.md`,
        })),
        ...['a', 'b', 'c', 'd', 'e', 'f'].map((letter) => ({ section: 'inbox', title: `x_${letter}_2123335979045978574.md: moved to SOURCES/x_${letter}_2123335979045978574.md`, url: null, detail: null })),
        { section: 'lint', title: '⚠️ Memory step: 2 errors, 0 memories written', url: null, detail: 'first: MEMORY/pattern_slot_resume.md: unavailable' },
        { section: 'lint', title: 'MEMORY/long-notes.md is over the 4 KB cap', url: null, detail: '5.2 KB' },
        { section: 'prs', title: 'issue Inbox ingest — rolling', url: 'https://github.com/example-owner/private-repo/pull/1', detail: null },
        { section: 'prs', title: 'example-owner/private-repo fix: wait for tree writes before removing the scratch dir', url: 'https://github.com/example-owner/private-repo/pull/1', detail: null },
        { section: 'run', title: 'PR #483 merged', url: null, detail: '0 new memories, 0 issues filed, 6 articles' },
        ...[['release', 'Claude Code 2.1.331'], ['tool', 'vercel-labs/ui'], ['tool', 'agent-tool-result-reducer'], ['pattern', 'Securing coding agents'], ['release', 'Code Review GA']].map(([kind, name]) => ({ section: 'flagged', title: `[${kind}] ${name}`, url: 'https://example.com/flag', detail: 'Compare with privaterepo' })),
        ...Array.from({ length: 60 }, () => ({ section: 'sessions', title: 'Aquila tick (Local)', url: null, detail: null })),
        ...Array.from({ length: 20 }, () => ({ section: 'sessions', title: 'Aquila tick (self-hosted)', url: null, detail: null })),
        ...Array.from({ length: 11 }, () => ({ section: 'sessions', title: 'Aquila tick (self-hosted standby)', url: null, detail: null })),
        ...['Agentic AI News Analysis — 2026-10-21', 'Agentic AI News Collection — 2026-10-21', 'Aquila 21 Oct'].map((title) => ({ section: 'sessions', title, url: null, detail: null })),
      ],
      news: '## 🎯 BLUF - Most relevant\n\n- **Claude 5.5** models are generally available; see [the release notes](https://example.com/release-notes).\n- A new `agent-sdk` release adds background tasks.\n\n1. Read the migration guide\n2. Re-run your evals\n\n## 📈 Trend Consolidation\n\n- **Agent skills, 20th day:** one repo went +1,006 stars today.\n\n## 🧰 T3 Code\n\n### Act or watch\n\n- Self-hosted and Local both on 5178.\n\n## 🛠️ Tools & Repos\n\n- A tool worth a look.',
      memories: [
        { memory_id: 'mem-pnpm', title: 'Prefer pnpm for personal projects', file: 'MEMORY/prefer-pnpm.md', state: 'pending' },
        { memory_id: 'mem-squash', title: 'Squash-merge own PRs once CI is green', file: 'MEMORY/squash-merge-own-prs.md', state: 'pending' },
        { memory_id: 'mem-wrong', title: 'Self-hosted runs Ubuntu 22.04', file: 'MEMORY/fact_memory_consolidation_stale_branch_blocks_worktree_creation_self-hosted_os.md', state: 'pending' },
      ],
      digest: {
        built_at: '2026-10-21T20:07:00.000Z',
        sections: [
          {
            kind: 'needs-you',
            items: [
              { title: 'Answer the BWS question on the myargus deploy values', detail: 'Blocks three repos', url: null, group: 'BWS migration', done: false, action: { label: 'Reply on the issue', url: 'https://github.com/example-owner/private-repo/issues/1' } },
              { title: 'Run the owner step that copies the deploy values', detail: 'About 5 minutes', url: null, group: 'BWS migration', done: false, action: { label: 'Open the steps', url: 'https://github.com/example-owner/private-repo/issues/1' } },
              { title: 'Check the phone sign-in on the new passkey', detail: null, url: null, group: null, done: true, action: null },
            ],
          },
          {
            kind: 'promotion-cards',
            items: [
              { title: 'myargus: promote abc1234 (briefing page)', detail: 'CI green, 3 commits', url: null, group: null, done: false, action: { label: 'Approve on the hub', url: 'https://ops.example/card/1' } },
              { title: 'frontend: promote def5678', detail: null, url: null, group: null, done: false, action: { label: 'Approve on the hub', url: 'https://ops.example/card/2' } },
            ],
          },
          { kind: 'slots', items: [{ title: 'issue running', detail: 'Slot 1 of 3', url: 'https://github.com/deanjstone/apps/issues/1', group: null, done: false, action: null }] },
          { kind: 'held-flags', items: [{ title: 'privaterepo ghi9012 held', detail: 'Waiting on the owner', url: null, group: null, done: false, action: null }] },
          { kind: 'overnight-review', items: [{ title: 'Overnight review: 4 sessions, 0 errors', detail: null, url: null, group: null, done: false, action: null }] },
          { kind: 'errors', items: [{ title: 'Slot 3 failed CI on private-repo', detail: 'Red on the Test job', url: 'https://github.com/example-owner/private-repo/pull/1', group: null, done: false, action: null }] },
        ],
      },
    }),
    seedDay('2026-10-21', {
      ops: [{ section: 'prs', title: 'issue Wire Run now controls', url: 'https://github.com/deanjstone/apps/pull/1', detail: null }],
      news: '- A quiet day',
      memories: [{ memory_id: 'mem-old', title: 'Use zed for editing', file: 'MEMORY/use-zed.md', state: 'keep' }],
    }),
    seedDay('2026-10-20', { ops: [], news: '', memories: [] }),
  ]
}

let briefings = seed()
let corrections = []

const json = (response, status, body) => {
  response.writeHead(status, { 'Content-Type': 'application/json' })
  response.end(JSON.stringify(body))
}

const summary = (b) => ({
  date: b.date,
  ops: b.ops.length,
  memories: b.memories.length,
  pending_reviews: b.memories.filter((m) => m.state === 'pending').length,
  created_at: b.created_at,
  updated_at: b.updated_at,
})

async function readJson(request) {
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return undefined
  }
}

const server = createServer(async (request, response) => {
  const origin = request.headers.origin
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    response.setHeader('Access-Control-Allow-Origin', origin)
    response.setHeader('Access-Control-Allow-Credentials', 'true')
    response.setHeader('Vary', 'Origin')
  }
  if (request.method === 'OPTIONS') {
    response.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '600' })
    return response.end()
  }

  const url = new URL(request.url ?? '/', 'http://localhost')
  const path = url.pathname

  if (path === '/__reset' && request.method === 'POST') {
    briefings = seed()
    corrections = []
    return json(response, 200, { ok: true })
  }
  if (!path.startsWith('/api/')) return json(response, 404, { error: 'not found' })
  const route = path.slice('/api'.length)

  if (request.method === 'GET' && route === '/briefings') {
    return json(response, 200, { briefings: [...briefings].sort((a, b) => b.date.localeCompare(a.date)).map(summary) })
  }
  if (request.method === 'GET' && route === '/briefings/latest') {
    const latest = [...briefings].sort((a, b) => b.date.localeCompare(a.date))[0]
    return latest ? json(response, 200, latest) : json(response, 404, { error: 'not found' })
  }
  const day = /^\/briefings\/(\d{4}-\d{2}-\d{2})$/.exec(route)
  if (request.method === 'GET' && day) {
    const found = briefings.find((b) => b.date === day[1])
    return found ? json(response, 200, found) : json(response, 404, { error: 'not found' })
  }
  const correct = /^\/briefings\/(\d{4}-\d{2}-\d{2})\/corrections$/.exec(route)
  if (request.method === 'POST' && correct) {
    const body = await readJson(request)
    if (body === undefined || body === null || typeof body !== 'object') return json(response, 400, { error: 'body is not valid JSON' })
    if (!['keep', 'edit', 'delete'].includes(body.action)) return json(response, 400, { error: 'action must be one of keep, edit, delete' })
    if (typeof body.memory_id !== 'string' || body.memory_id === '') return json(response, 400, { error: 'memory_id is required' })
    if (body.action === 'edit' && (typeof body.text !== 'string' || body.text === '')) return json(response, 400, { error: 'text is required' })
    const found = briefings.find((b) => b.date === correct[1])
    const memory = found?.memories.find((m) => m.memory_id === body.memory_id)
    if (!found || !memory) return json(response, 404, { error: 'not found' })
    memory.state = body.action
    corrections = corrections.filter((c) => !(c.briefing_date === found.date && c.memory_id === memory.memory_id && c.applied_at === null))
    const queued = {
      id: `corr-${corrections.length + 1}-${Date.now()}`,
      briefing_date: found.date,
      memory_id: memory.memory_id,
      title: memory.title,
      file: memory.file,
      action: body.action,
      text: body.action === 'edit' ? body.text : null,
      device: 'pwa',
      created_at: new Date().toISOString(),
      applied_at: null,
    }
    corrections.push(queued)
    return json(response, 201, queued)
  }
  if (request.method === 'GET' && route === '/corrections') {
    const state = url.searchParams.get('state') ?? 'pending'
    return json(response, 200, { corrections: corrections.filter((c) => (state === 'applied') === (c.applied_at !== null)) })
  }
  return json(response, 404, { error: 'not found' })
})

server.listen(PORT, '127.0.0.1', () => console.log(`fake briefings hub on http://127.0.0.1:${PORT}/api`))
