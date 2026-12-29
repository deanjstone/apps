import type { Briefing, DigestItem, OpsItem } from './briefings'
import { safeHref } from './ops'

// The page's reading logic, kept out of the components so each rule has a test: what the owner
// must do, how rows group, how many show, and how the news splits into topics.

/** The most rows a group shows before "Show N more". */
export const VISIBLE_ROWS = 5

export interface ActionRow {
  id: string
  title: string
  detail: string | null
  done: boolean
  /** The digest's own grouping label, or null to group by the repo in the title. */
  group: string | null
  kind: string
  /** The one recommended action. `href` is null when there is no safe link to open. */
  action: { label: string; href: string | null } | null
}

const ACTION_KINDS = ['needs-you', 'promotion-cards'] as const

function actionFor(item: DigestItem): ActionRow['action'] {
  if (item.action) return { label: item.action.label, href: safeHref(item.action.url) }
  const href = safeHref(item.url)
  return href ? { label: 'Open', href } : null
}

/** What the owner must do today, in reading order: needs-you, then promotion cards. */
export function buildActions(briefing: Briefing): ActionRow[] {
  const rows: ActionRow[] = []
  for (const kind of ACTION_KINDS) {
    for (const section of briefing.digest?.sections ?? []) {
      if (section.kind !== kind) continue
      section.items.forEach((item, index) => {
        rows.push({
          id: `${kind}-${index}`,
          title: item.title,
          detail: item.detail,
          done: item.done,
          group: item.group,
          kind,
          action: actionFor(item),
        })
      })
    }
  }
  return rows
}

export function takeVisible<T>(rows: T[], expanded: boolean, limit = VISIBLE_ROWS): { visible: T[]; hidden: number } {
  if (expanded || rows.length <= limit) return { visible: rows, hidden: 0 }
  return { visible: rows.slice(0, limit), hidden: rows.length - limit }
}

export interface Group<T> {
  label: string
  items: T[]
}

const OTHER = 'Other'

// Largest group first, ties in reading order, the catch-all last.
export function groupBy<T>(items: T[], keyOf: (item: T) => string | null): Group<T>[] {
  const groups = new Map<string, T[]>()
  const loose: T[] = []
  for (const item of items) {
    const key = keyOf(item)
    if (key === null) {
      loose.push(item)
      continue
    }
    groups.set(key, [...(groups.get(key) ?? []), item])
  }
  const named = [...groups.entries()].map(([label, rows]) => ({ label, items: rows }))
  named.sort((a, b) => b.items.length - a.items.length)
  return loose.length > 0 ? [...named, { label: OTHER, items: loose }] : named
}

const REPO_HASH = /^(?:[\w.-]+\/)?([\w.-]+)#\d+/
const REPO_SLASH = /^([\w.-]+)\/\d+\b/

export function repoOf(title: string): string | null {
  return REPO_HASH.exec(title)?.[1] ?? REPO_SLASH.exec(title)?.[1] ?? null
}

export function groupByRepo<T extends { title: string }>(items: T[]): Group<T>[] {
  return groupBy(items, (item) => repoOf(item.title))
}

const KIND_LABEL: Record<string, string> = { 'needs-you': 'Needs you', 'promotion-cards': 'Promotion cards', memories: 'Memories' }

// A step's group: the digest's own label, else the repo in its title, else what kind of step it is.
export function groupByLabelOrRepo(rows: ActionRow[]): Group<ActionRow>[] {
  return groupBy(rows, (row) => row.group ?? repoOf(row.title) ?? KIND_LABEL[row.kind] ?? null)
}

export function groupSessionsByHost(items: OpsItem[]): Group<OpsItem>[] {
  return groupBy(items, (item) => /\(([^)]+)\)\s*$/.exec(item.title)?.[1] ?? null)
}

export function groupFlagged(items: OpsItem[]): Group<OpsItem>[] {
  return groupBy(items, (item) => /^\[([^\]]+)\]/.exec(item.title)?.[1] ?? null)
}

export interface RepeatedRow {
  title: string
  detail: string | null
  url: string | null
  count: number
}

/** Rows with the same title and detail become one row with a count, in order of first appearance. */
export function collapseRepeats(items: OpsItem[]): RepeatedRow[] {
  const rows = new Map<string, RepeatedRow>()
  for (const item of items) {
    const key = `${item.title}\u0000${item.detail ?? ''}`
    const row = rows.get(key)
    if (row) row.count += 1
    else rows.set(key, { title: item.title, detail: item.detail, url: item.url, count: 1 })
  }
  return [...rows.values()]
}

export interface NewsTopic {
  id: string
  title: string
  /** The markdown under the heading, heading line left out. */
  source: string
  /** The first line of the topic as plain text, for the one-line header. */
  summary: string
}

const SUMMARY_LENGTH = 110

function plainSummary(source: string): string {
  const line = source.split('\n').find((candidate) => candidate.trim() !== '' && !/^#{1,4}\s/.test(candidate)) ?? ''
  const plain = line
    .replace(/^\s*(?:[-*]|\d+[.)])\s+/, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`]/g, '')
    .trim()
  return plain.length > SUMMARY_LENGTH ? `${plain.slice(0, SUMMARY_LENGTH - 1).trimEnd()}…` : plain
}

/** One topic per `##` heading; text before the first heading is its own "Today" topic. */
export function splitNews(news: string): NewsTopic[] {
  if (news.trim() === '') return []
  const topics: Array<{ title: string; lines: string[] }> = [{ title: 'Today', lines: [] }]
  for (const line of news.replace(/\r\n/g, '\n').split('\n')) {
    const heading = /^##\s+(.*)$/.exec(line)
    if (heading) topics.push({ title: heading[1].trim(), lines: [] })
    else topics[topics.length - 1].lines.push(line)
  }
  return topics
    .map((topic, index) => ({ title: topic.title, source: topic.lines.join('\n').trim(), id: `news-${index}` }))
    .filter((topic) => topic.source !== '')
    .map((topic) => ({ ...topic, summary: plainSummary(topic.source) }))
}
