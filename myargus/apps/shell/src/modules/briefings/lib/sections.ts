import type { Briefing, DigestItem, OpsItem } from './briefings'
import { safeHref } from './ops'
import { collapseRepeats, groupBy, groupByRepo, groupFlagged, groupSessionsByHost, repoOf, splitNews, type Group } from './triage'

// The page's sections as data: which exist, in what order, how each reads on one line, and
// which start open. The components only draw this, so the rules live in one tested place.

export interface Row {
  key: string
  title: string
  detail: string | null
  href: string | null
  /** More than 1 when identical rows were collapsed into this one. */
  count: number
  done: boolean
}

export interface Subsection {
  id: string
  title: string
  count: number
  summary: string
  /** Rows, grouped. The groups' headings show only when there is more than one group. */
  groups: Group<Row>[]
  /** A news topic's markdown, in place of groups. */
  markdown?: string
}

export type SectionId = 'memories' | 'problems' | 'in-flight' | 'flagged' | 'overnight' | 'news'

export interface Section {
  id: SectionId
  title: string
  count: number
  /** One line under the title when the section is closed. */
  summary: string
  /** Whether the section starts open with no stored choice: it needs action. */
  defaultOpen: boolean
  subsections: Subsection[]
}

const plural = (count: number, singular: string, many = `${singular}s`) => `${count} ${count === 1 ? singular : many}`

const toRow = (key: string, item: OpsItem): Row => {
  const tidy = tidyOps(item)
  return { key, title: tidy.title, detail: tidy.detail, href: safeHref(item.url), count: 1, done: false }
}

const digestRow = (key: string, item: DigestItem): Row => ({
  key,
  title: item.title,
  detail: item.detail,
  href: safeHref(item.action?.url ?? item.url),
  count: 1,
  done: item.done,
})

const MIRRORED_PATH = /^create: ISSUES\/\d{4}-\d{2}-\d{2}_(issue|pr)_[^_]+_(.+?)\.md$/
const INBOX_MOVE = /^(.+?): moved to (SOURCES)\/.+$/

/** The useful part of a noisy row: a mirrored issue's file path as words, an inbox move as file plus move. */
export function tidyOps(item: OpsItem): OpsItem {
  const mirrored = item.detail ? MIRRORED_PATH.exec(item.detail) : null
  if (item.section === 'issues-mirrored' && mirrored) return { ...item, detail: `${mirrored[1]} · ${mirrored[2].replace(/-/g, ' ')}` }
  const move = INBOX_MOVE.exec(item.title)
  if (item.section === 'inbox' && move) return { ...item, title: move[1], detail: `moved to ${move[2]}` }
  return item
}

const sectionCount = (subsections: Subsection[]) => subsections.reduce((total, subsection) => total + subsection.count, 0)

const subsection = (id: string, title: string, groups: Group<Row>[], noun: (count: number) => string): Subsection => {
  const count = groups.reduce((total, group) => total + group.items.reduce((sum, row) => sum + row.count, 0), 0)
  return { id, title, count, summary: noun(count), groups }
}

const flat = (rows: Row[]): Group<Row>[] => (rows.length > 0 ? [{ label: 'All', items: rows }] : [])

// The ops sections, with the heading, the noun the summary uses, and how rows group.
const OPS: Record<string, { title: string; noun: (count: number) => string; group: (items: OpsItem[]) => Group<Row>[] }> = {
  run: { title: 'Run', noun: (n) => plural(n, 'run'), group: (items) => flat(items.map((item, index) => toRow(`run-${index}`, item))) },
  inbox: { title: 'Inbox', noun: (n) => plural(n, 'inbox file'), group: (items) => flat(items.map((item, index) => toRow(`inbox-${index}`, item))) },
  topics: { title: 'Topic splits', noun: (n) => plural(n, 'topic split'), group: (items) => flat(items.map((item, index) => toRow(`topics-${index}`, item))) },
  corrections: { title: 'Corrections', noun: (n) => plural(n, 'correction'), group: (items) => flat(items.map((item, index) => toRow(`corrections-${index}`, item))) },
  'issues-filed': { title: 'Filed issues', noun: (n) => plural(n, 'filed issue'), group: (items) => repoGroups('issues-filed', items) },
  'issues-mirrored': { title: 'Mirrored issues', noun: (n) => plural(n, 'mirrored issue'), group: (items) => repoGroups('issues-mirrored', items) },
  sessions: {
    title: 'Sessions',
    noun: (n) => plural(n, 'session'),
    group: (items) =>
      groupSessionsByHost(items).map((group) => ({
        label: group.label,
        items: collapseRepeats(group.items).map((row, index) => ({ key: `sessions-${group.label}-${index}`, title: row.title, detail: row.detail, href: safeHref(row.url), count: row.count, done: false })),
      })),
  },
}

function repoGroups(section: string, items: OpsItem[]): Group<Row>[] {
  return groupByRepo(items).map((group) => ({ label: group.label, items: group.items.map((item, index) => toRow(`${section}-${group.label}-${index}`, item)) }))
}

const OVERNIGHT_ORDER = ['run', 'inbox', 'topics', 'corrections', 'issues-filed', 'issues-mirrored', 'sessions']
const HANDLED_ELSEWHERE = new Set(['memories', 'lint', 'prs', 'flagged'])

const opsOf = (briefing: Briefing, section: string) => briefing.ops.filter((item) => item.section === section)
const digestOf = (briefing: Briefing, kind: string) => (briefing.digest?.sections ?? []).filter((section) => section.kind === kind).flatMap((section) => section.items)

function digestSubsection(id: string, title: string, items: DigestItem[], noun: (count: number) => string): Subsection | null {
  if (items.length === 0) return null
  const keyed = items.map((item, index) => ({ row: digestRow(`${id}-${index}`, item), label: item.group ?? repoOf(item.title) }))
  const groups = groupBy(keyed, (entry) => entry.label).map((group) => ({ label: group.label, items: group.items.map((entry) => entry.row) }))
  return subsection(id, title, groups, noun)
}

const present = (list: Array<Subsection | null>): Subsection[] => list.filter((entry): entry is Subsection => entry !== null)

// Largest first, three at most, so the closed header says where the bulk is.
function summarise(subsections: Subsection[]): string {
  return [...subsections]
    .sort((a, b) => b.count - a.count)
    .slice(0, 3)
    .map((entry) => entry.summary)
    .join(' · ')
}

function memoriesSection(briefing: Briefing): Section | null {
  const changes = opsOf(briefing, 'memories')
  const total = briefing.memories.length
  if (total === 0 && changes.length === 0) return null
  const queued = briefing.memories.filter((memory) => memory.state === 'edit' || memory.state === 'delete').length
  const subsections = changes.length > 0 ? [subsection('memory-changes', 'Memory changes', flat(changes.map((item, index) => toRow(`memories-${index}`, item))), (n) => plural(n, 'memory change'))] : []
  const summary = total === 0 ? plural(changes.length, 'memory change') : `${total} added${queued > 0 ? ` · ${queued} queued` : ''}`
  return { id: 'memories', title: 'New memories', count: total, summary, defaultOpen: false, subsections }
}

function problemsSection(briefing: Briefing): Section | null {
  const subsections = present([
    digestSubsection('errors', 'Errors', digestOf(briefing, 'errors'), (n) => plural(n, 'error')),
    opsOf(briefing, 'lint').length > 0 ? subsection('lint', 'Lint failures', flat(opsOf(briefing, 'lint').map((item, index) => toRow(`lint-${index}`, item))), (n) => plural(n, 'lint failure')) : null,
  ])
  const count = sectionCount(subsections)
  if (count === 0) return null
  return { id: 'problems', title: 'Problems', count, summary: plural(count, 'problem'), defaultOpen: true, subsections }
}

function inFlightSection(briefing: Briefing): Section | null {
  const prs = opsOf(briefing, 'prs')
  const subsections = present([
    digestSubsection('slots', 'Slots', digestOf(briefing, 'slots'), (n) => plural(n, 'slot')),
    digestSubsection('held-flags', 'Held flags', digestOf(briefing, 'held-flags'), (n) => plural(n, 'held flag')),
    prs.length > 0 ? subsection('prs', 'Open PRs', repoGroups('prs', prs), (n) => plural(n, 'open PR')) : null,
  ])
  const count = sectionCount(subsections)
  if (count === 0) return null
  return { id: 'in-flight', title: 'In flight', count, summary: subsections.map((entry) => entry.summary).join(' · '), defaultOpen: false, subsections }
}

function flaggedSection(briefing: Briefing): Section | null {
  const flagged = opsOf(briefing, 'flagged')
  if (flagged.length === 0) return null
  const groups = groupFlagged(flagged).map((group) => ({ label: group.label, items: group.items.map((item, index) => toRow(`flagged-${group.label}-${index}`, item)) }))
  const summary = groups
    .slice(0, 3)
    .map((group) => `${group.items.length} ${group.label}`)
    .join(' · ')
  const entry: Subsection = { id: 'flagged', title: 'Flagged', count: flagged.length, summary, groups }
  return { id: 'flagged', title: 'Flagged for a look', count: flagged.length, summary, defaultOpen: false, subsections: [entry] }
}

function overnightSection(briefing: Briefing): Section | null {
  const known = OVERNIGHT_ORDER.filter((section) => opsOf(briefing, section).length > 0).map((section) => {
    const definition = OPS[section]
    return subsection(section, definition.title, definition.group(opsOf(briefing, section)), definition.noun)
  })
  const knownDigest = new Set(['needs-you', 'promotion-cards', 'errors', 'slots', 'held-flags', 'overnight-review'])
  const extraKinds = [...new Set((briefing.digest?.sections ?? []).map((section) => section.kind))].filter((kind) => !knownDigest.has(kind))
  const extraOps = [...new Set(briefing.ops.map((item) => item.section))].filter((section) => !OPS[section] && !HANDLED_ELSEWHERE.has(section) && section !== 'sessions')
  const subsections = present([digestSubsection('overnight-review', 'Overnight review', digestOf(briefing, 'overnight-review'), (n) => plural(n, 'review line'))])
  subsections.push(...known)
  subsections.push(
    ...present(extraKinds.map((kind) => digestSubsection(`digest-${kind}`, kind, digestOf(briefing, kind), (n) => plural(n, 'item')))),
    ...extraOps.map((section) => subsection(`ops-${section}`, section, flat(opsOf(briefing, section).map((item, index) => toRow(`${section}-${index}`, item))), (n) => plural(n, 'item')))
  )
  const count = sectionCount(subsections)
  if (count === 0) return null
  return { id: 'overnight', title: 'Overnight', count, summary: summarise(subsections), defaultOpen: false, subsections }
}

function newsSection(briefing: Briefing): Section | null {
  const topics = splitNews(briefing.news)
  if (topics.length === 0) return null
  const subsections: Subsection[] = topics.map((topic) => ({ id: topic.id, title: topic.title, count: 1, summary: topic.summary, groups: [], markdown: topic.source }))
  return { id: 'news', title: 'News', count: topics.length, summary: topics[0].summary, defaultOpen: false, subsections }
}

/** The page's sections in reading order; a section with nothing in it is left out. */
export function buildSections(briefing: Briefing): Section[] {
  return [memoriesSection, problemsSection, inFlightSection, flaggedSection, overnightSection, newsSection]
    .map((build) => build(briefing))
    .filter((section): section is Section => section !== null)
}

/** Done against left: done needs-you and promotion items. */
export function progressOf(briefing: Briefing): { done: number; total: number } {
  const actions = ['needs-you', 'promotion-cards'].flatMap((kind) => digestOf(briefing, kind))
  return { done: actions.filter((item) => item.done).length, total: actions.length }
}
