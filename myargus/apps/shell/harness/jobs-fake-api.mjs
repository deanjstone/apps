// A stand-in for the jobs-api Worker (workers/jobs-api) for the browser check. It serves the
// Roles API contract from memory, with dates relative to today in Example City so the
// fixtures are always open. Scenario is set with POST /__scenario {"mode": ...}:
//   ok (default) · empty · error · unauthorised · detail-error
//   node apps/shell/harness/jobs-fake-api.mjs [port]
import { createServer } from 'node:http'

const port = Number(process.argv[2] ?? 4192)
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' })
const inDays = (days) => dayFormat.format(new Date(Date.now() + days * 86_400_000))
const today = dayFormat.format(new Date())

const note = (r, fit) => `---
created: ${r.discoveredOn}
type: work/job-discovery
source: ${r.source}
agency: ${r.agency}
classification: ${r.classification}
status: ${r.status}
tags:
  - work
  - discovery
---

# ${r.title}

${r.agency} · closes ${r.closingDate} · ${r.officeArrangement} · ${r.locations} · [Listing](${r.source})

## Fit: ${fit}/5

Strong match on service-desk leadership and stakeholder management, with some gaps in formal vendor contracting.

**Strongest matches**
- Led a 40-seat service desk through a platform migration
- ITIL 4 Foundation certified
- Stakeholder reporting to senior executives

**Gaps**
- No current background check
- Limited exposure to large-scale vendor contracts

## Response gathering

1. Open with the service-desk migration outcome.
2. Quote the reduction in ticket backlog with the figure.
3. Name the clearance gap and the plan to address it.

> [!quote]- Listing
> Office arrangement: ${r.officeArrangement}. Hybrid working is supported after probation.
>
> Lead the service desk team, manage incident and problem processes, and report on service levels to executive stakeholders.
>
> Eligibility
> Must hold the right to work. Ability to obtain and maintain a background check.
`

const ROLES = [
  { id: 'a05000000000000002', title: 'ICT Support Manager: Service Desk', agency: 'Department of Examples', classification: 'G6', positionNumber: 'POS/00001/26', closingDate: inDays(1), officeArrangement: 'Flexible', locations: 'Example City', salary: '$99,733 to $112,431', fitScore: 4, status: 'discovered', discoveredOn: inDays(-20) },
  { id: 'a05000000000000001', title: 'Senior Data Platform Engineer (AI enablement)', agency: 'Example Data Agency', classification: 'G7', positionNumber: 'POS/00001/26', closingDate: inDays(5), officeArrangement: 'On-site', locations: 'Example City', salary: '$128,000 to $145,000', fitScore: 5, status: 'reviewing', discoveredOn: inDays(-9) },
  { id: 'a05000000000000003', title: 'Assistant Director, Digital Services', agency: 'Department of Samples', classification: 'G7', positionNumber: 'POS/00001/26', closingDate: inDays(12), officeArrangement: 'Flexible', locations: 'Example City, Example City', salary: '$121,500 to $134,200', fitScore: 3, status: 'discovered', discoveredOn: inDays(-3) },
  { id: 'a05000000000000004', title: 'Industry Intelligence Analyst', agency: 'Example Housing', classification: 'G2-G3-G4-G5-G6-G7-G8', positionNumber: 'POS/00001/26', closingDate: inDays(19), officeArrangement: 'Remote', locations: 'Anywhere in Australia', salary: '$102,000 to $110,000', fitScore: null, status: 'discovered', discoveredOn: inDays(-1) },
  { id: 'a05000000000000005', title: 'Machine Learning Operations Lead', agency: 'Example Space Office', classification: 'G7', positionNumber: 'POS/00001/26', closingDate: inDays(26), officeArrangement: 'Flexible', locations: 'Adelaide SA', salary: '$125,400 to $138,900', fitScore: 2, status: 'applied', discoveredOn: inDays(-6) },
].map((r) => ({ ...r, source: `https://jobs.example.invalid/s/job-details?Id=${r.id}` }))

let mode = 'ok'

const send = (res, status, payload) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(payload))
}

createServer((req, res) => {
  const origin = req.headers.origin ?? '*'
  res.setHeader('Access-Control-Allow-Origin', origin)
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Accept, Content-Type')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS, POST')
  if (req.method === 'OPTIONS') return void res.writeHead(204).end()

  const { pathname } = new URL(req.url ?? '/', 'http://x')
  if (req.method === 'POST' && pathname === '/__scenario') {
    let body = ''
    req.on('data', (chunk) => (body += chunk))
    req.on('end', () => {
      mode = JSON.parse(body).mode
      send(res, 200, { mode })
    })
    return
  }
  if (req.headers.authorization !== 'Bearer harness') return void send(res, 401, { error: 'Unauthorized' })
  if (mode === 'unauthorised') return void send(res, 401, { error: 'Unauthorized' })
  if (mode === 'error') return void send(res, 502, { error: 'origin_unavailable' })

  if (pathname === '/jobs/roles') return void send(res, 200, { asOf: today, roles: mode === 'empty' ? [] : ROLES })
  const match = pathname.match(/^\/jobs\/roles\/([^/]+)$/)
  const found = match && ROLES.find((r) => r.id === decodeURIComponent(match[1]))
  if (found && mode === 'detail-error') return void send(res, 502, { error: 'origin_unavailable' })
  if (found) return void send(res, 200, { ...found, body: note(found, found.fitScore ?? 3), syncedAt: new Date(Date.now() - 3 * 3_600_000).toISOString() })
  send(res, 404, { error: 'not_found' })
}).listen(port, '127.0.0.1', () => console.log(`fake jobs api on http://127.0.0.1:${port}`))
