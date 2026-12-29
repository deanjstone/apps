import { describe, expect, it } from 'vitest'
import type { Briefing, DigestItem, DigestSection, OpsItem } from './briefings'
import { buildSections, progressOf, tidyOps } from './sections'

const op = (section: string, title: string, detail: string | null = null, url: string | null = null): OpsItem => ({ section, title, detail, url })
const item = (title: string, extra: Partial<DigestItem> = {}): DigestItem => ({ title, detail: null, url: null, group: null, done: false, action: null, ...extra })
const digest = (...sections: DigestSection[]) => ({ built_at: '2026-11-24T20:07:00Z', sections })

const base: Briefing = {
  date: '2026-11-25',
  ops: [],
  news: '',
  memories: [],
  created_at: '2026-11-24T19:30:00.000Z',
  updated_at: '2026-11-24T19:30:00.000Z',
}

const ids = (briefing: Briefing) => buildSections(briefing).map((section) => section.id)

describe('buildSections', () => {
  it('orders memories, problems, in flight, flagged, overnight, news and leaves out empty ones', () => {
    const briefing: Briefing = {
      ...base,
      ops: [op('sessions', 'Aquila tick (Local)'), op('flagged', '[tool] x'), op('prs', 'issue Inbox'), op('lint', 'Memory step: 2 errors')],
      news: '## BLUF\n\n- one',
      memories: [{ memory_id: 'a', title: 'A', file: 'MEMORY/a.md', state: 'pending' }],
    }
    expect(ids(briefing)).toEqual(['memories', 'problems', 'in-flight', 'flagged', 'overnight', 'news'])
    expect(ids(base)).toEqual([])
  })

  it('opens the sections that need action: problems; memories and the rest start closed', () => {
    const briefing: Briefing = {
      ...base,
      ops: [op('sessions', 'x'), op('lint', 'bad'), op('flagged', '[tool] x')],
      news: '## BLUF\n\n- one',
      memories: [{ memory_id: 'a', title: 'A', file: 'MEMORY/a.md', state: 'pending' }],
    }
    const open = Object.fromEntries(buildSections(briefing).map((section) => [section.id, section.defaultOpen]))
    expect(open).toEqual({ memories: false, problems: true, flagged: false, overnight: false, news: false })
  })

  it('summarises new memories as added, with any queued edits or deletes', () => {
    const keptOnly: Briefing = {
      ...base,
      memories: Array.from({ length: 50 }, (_, index) => ({ memory_id: `m-${index}`, title: `M${index}`, file: `MEMORY/m-${index}.md`, state: 'pending' as const })),
    }
    expect(buildSections(keptOnly)[0]).toMatchObject({ defaultOpen: false, count: 50, summary: '50 added' })

    const withQueued: Briefing = {
      ...base,
      memories: [
        { memory_id: 'a', title: 'A', file: 'MEMORY/a.md', state: 'pending' },
        { memory_id: 'b', title: 'B', file: 'MEMORY/b.md', state: 'delete' },
        { memory_id: 'c', title: 'C', file: 'MEMORY/c.md', state: 'edit' },
      ],
    }
    expect(buildSections(withQueued)[0]).toMatchObject({ defaultOpen: false, count: 3, summary: '3 added · 2 queued' })
  })

  it('gives each section a count and a one-line summary', () => {
    const briefing: Briefing = {
      ...base,
      ops: [...Array.from({ length: 11 }, (_, index) => op('issues-mirrored', `context#${index}`)), ...Array.from({ length: 6 }, (_, index) => op('inbox', `x_${index}.md: moved to SOURCES/x_${index}.md`)), op('sessions', 'Aquila tick (Local)'), op('sessions', 'Aquila tick (Local)')],
      memories: [
        { memory_id: 'a', title: 'A', file: 'MEMORY/a.md', state: 'pending' },
        { memory_id: 'b', title: 'B', file: 'MEMORY/b.md', state: 'keep' },
      ],
    }
    const [memories, overnight] = buildSections(briefing)
    expect(memories).toMatchObject({ count: 2, summary: '2 added' })
    expect(overnight).toMatchObject({ count: 19, summary: '11 mirrored issues · 6 inbox files · 2 sessions' })
  })

  it('moves memory-change rows into the memory section and out of overnight', () => {
    const briefing: Briefing = { ...base, ops: [op('memories', 'a.md: moved to SOURCES/a.md')], memories: [{ memory_id: 'a', title: 'A', file: 'MEMORY/a.md', state: 'pending' }] }
    const sections = buildSections(briefing)
    expect(sections.map((section) => section.id)).toEqual(['memories'])
    expect(sections[0].subsections.map((subsection) => subsection.title)).toEqual(['Memory changes'])
  })

  it('groups mirrored issues by repo and sessions by host, repeats collapsed to one row with a count', () => {
    const briefing: Briefing = {
      ...base,
      ops: [op('issues-mirrored', 'frontend#1'), op('issues-mirrored', 'reader#2'), op('issues-mirrored', 'frontend#3'), ...Array.from({ length: 3 }, () => op('sessions', 'Aquila tick (Local)')), op('sessions', 'Aquila tick (self-hosted)')],
    }
    const overnight = buildSections(briefing).find((section) => section.id === 'overnight')
    const mirrored = overnight?.subsections.find((subsection) => subsection.id === 'issues-mirrored')
    expect(mirrored?.groups.map((group) => [group.label, group.items.length])).toEqual([['frontend', 2], ['reader', 1]])
    const sessions = overnight?.subsections.find((subsection) => subsection.id === 'sessions')
    expect(sessions?.groups.map((group) => [group.label, group.items.map((row) => row.count)])).toEqual([['Local', [3]], ['self-hosted', [1]]])
  })

  it('puts digest errors with the lint failures under Problems', () => {
    const briefing: Briefing = { ...base, ops: [op('lint', 'MEMORY/big.md is over 4 KB')], digest: digest({ kind: 'errors', items: [item('Slot 3 failed CI')] }) }
    const problems = buildSections(briefing).find((section) => section.id === 'problems')
    expect(problems?.count).toBe(2)
    expect(problems?.summary).toBe('2 problems')
  })

  it('puts the digest slots, held flags and open PRs under In flight', () => {
    const briefing: Briefing = {
      ...base,
      ops: [op('prs', 'issue Inbox ingest')],
      digest: digest({ kind: 'slots', items: [item('issue running')] }, { kind: 'held-flags', items: [item('privaterepo abc123 held')] }),
    }
    const flight = buildSections(briefing).find((section) => section.id === 'in-flight')
    expect(flight?.subsections.map((subsection) => subsection.title)).toEqual(['Slots', 'Held flags', 'Open PRs'])
    expect(flight?.summary).toBe('1 slot · 1 held flag · 1 open PR')
  })

  it('keeps an unknown ops section and an unknown digest kind, after the known ones', () => {
    const briefing: Briefing = { ...base, ops: [op('sessions', 's'), op('weather', 'rain')], digest: digest({ kind: 'surprise', items: [item('odd')] }) }
    const overnight = buildSections(briefing).find((section) => section.id === 'overnight')
    expect(overnight?.subsections.map((subsection) => subsection.title)).toEqual(['Sessions', 'surprise', 'weather'])
  })

  it('splits the news into one subsection per topic, each with its own markdown', () => {
    const briefing: Briefing = { ...base, news: '## 🎯 BLUF\n\n- **Big** thing\n\n## 🧰 T3\n\n- two' }
    const news = buildSections(briefing).find((section) => section.id === 'news')
    expect(news?.count).toBe(2)
    expect(news?.subsections.map((subsection) => [subsection.title, subsection.markdown])).toEqual([
      ['🎯 BLUF', '- **Big** thing'],
      ['🧰 T3', '- two'],
    ])
    expect(news?.subsections[0].summary).toBe('Big thing')
  })
})

describe('tidyOps: say the useful part of a noisy row', () => {
  it('turns a mirrored-issue file path into its title words', () => {
    expect(tidyOps(op('issues-mirrored', 'issue', 'create: ISSUES/2026-11-24_issue_context-481_fix-vault-maintain-lint.md', 'https://github.com/x/y/issues/1'))).toMatchObject({
      title: 'issue',
      detail: 'issue · fix vault maintain lint',
    })
  })

  it('splits an inbox move into the file and the move', () => {
    expect(tidyOps(op('inbox', 'x_a.md: moved to SOURCES/x_a.md'))).toMatchObject({ title: 'x_a.md', detail: 'moved to SOURCES' })
  })

  it('leaves other rows as they are', () => {
    expect(tidyOps(op('prs', 'issue t', 'CI green'))).toMatchObject({ title: 'issue t', detail: 'CI green' })
  })
})

describe('progressOf: done against left', () => {
  it('counts done action items and does not count memories', () => {
    const briefing: Briefing = {
      ...base,
      memories: [
        { memory_id: 'a', title: 'A', file: 'MEMORY/a.md', state: 'pending' },
        { memory_id: 'b', title: 'B', file: 'MEMORY/b.md', state: 'delete' },
      ],
      digest: digest({ kind: 'needs-you', items: [item('one', { done: true }), item('two')] }, { kind: 'slots', items: [item('not an action')] }),
    }
    expect(progressOf(briefing)).toEqual({ done: 1, total: 2 })
  })

  it('is zero of zero with nothing to do even when new memories exist', () => {
    const withMemories: Briefing = { ...base, memories: [{ memory_id: 'a', title: 'A', file: 'MEMORY/a.md', state: 'pending' }] }
    expect(progressOf(base)).toEqual({ done: 0, total: 0 })
    expect(progressOf(withMemories)).toEqual({ done: 0, total: 0 })
  })
})
