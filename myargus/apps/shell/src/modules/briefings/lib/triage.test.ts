import { describe, expect, it } from 'vitest'
import type { Briefing, OpsItem } from './briefings'
import { buildActions, collapseRepeats, groupByLabelOrRepo, groupByRepo, groupFlagged, groupSessionsByHost, splitNews, takeVisible } from './triage'

const ops = (section: string, title: string, detail: string | null = null, url: string | null = null): OpsItem => ({ section, title, detail, url })

const base: Briefing = {
  date: '2026-11-25',
  ops: [],
  news: '',
  memories: [],
  created_at: '2026-11-24T19:30:00.000Z',
  updated_at: '2026-11-24T19:30:00.000Z',
}

describe('buildActions: what the owner must do, in reading order', () => {
  it('puts needs-you first, then promotion cards, and does not add a memory review step', () => {
    const briefing: Briefing = {
      ...base,
      memories: [
        { memory_id: 'a', title: 'A', file: 'MEMORY/a.md', state: 'pending' },
        { memory_id: 'b', title: 'B', file: 'MEMORY/b.md', state: 'keep' },
      ],
      digest: {
        built_at: '2026-11-24T20:07:00Z',
        sections: [
          { kind: 'promotion-cards', items: [{ title: 'Promote privaterepo abc123', detail: null, url: 'https://ops.example/card/1', group: null, done: false, action: { label: 'Approve on the hub', url: 'https://ops.example/card/1' } }] },
          { kind: 'needs-you', items: [{ title: 'Answer the BWS question', detail: null, url: null, group: null, done: false, action: { label: 'Reply on the issue', url: 'https://github.com/example-owner/private-repo/issues/1' } }] },
        ],
      },
    }
    const actions = buildActions(briefing)
    expect(actions.map((action) => action.title)).toEqual(['Answer the BWS question', 'Promote privaterepo abc123'])
    expect(actions[0].action).toEqual({ label: 'Reply on the issue', href: 'https://github.com/example-owner/private-repo/issues/1' })
    expect(actions[1].action).toEqual({ label: 'Approve on the hub', href: 'https://ops.example/card/1' })
  })

  it('has no actions with no digest even when new memories exist', () => {
    const briefing: Briefing = { ...base, memories: [{ memory_id: 'a', title: 'A', file: 'MEMORY/a.md', state: 'pending' }] }
    expect(buildActions(briefing)).toEqual([])
  })

  it('counts done items for progress and never shows an unsafe link', () => {
    const briefing: Briefing = {
      ...base,
      digest: {
        built_at: '2026-11-24T20:07:00Z',
        sections: [
          {
            kind: 'needs-you',
            items: [
              { title: 'Done thing', detail: null, url: null, group: null, done: true, action: null },
              { title: 'Bad link', detail: null, url: null, group: null, done: false, action: { label: 'Open', url: 'javascript:alert(1)' } },
            ],
          },
        ],
      },
    }
    const actions = buildActions(briefing)
    expect(actions.map((action) => action.done)).toEqual([true, false])
    expect(actions[1].action).toEqual({ label: 'Open', href: null })
  })
})

describe('groupByLabelOrRepo: related steps share a group', () => {
  const row = (title: string, kind: string, group: string | null = null) => ({ id: title, title, detail: null, done: false, group, kind, action: null })

  it('uses the digest label first, then the repo, then the kind of step', () => {
    const groups = groupByLabelOrRepo([
      row('Answer BWS', 'needs-you', 'BWS migration'),
      row('Rotate token', 'needs-you', 'BWS migration'),
      row('frontend#12 approve', 'promotion-cards'),
      row('Promote myargus abc123', 'promotion-cards'),
      row('Review 2 new memories', 'memories'),
    ])
    expect(groups.map((group) => [group.label, group.items.length])).toEqual([
      ['BWS migration', 2],
      ['frontend', 1],
      ['Promotion cards', 1],
      ['Memories', 1],
    ])
  })
})

describe('takeVisible: at most five rows, the rest behind "Show N more"', () => {
  it('shows five and counts the rest', () => {
    const rows = [1, 2, 3, 4, 5, 6, 7]
    expect(takeVisible(rows, false)).toEqual({ visible: [1, 2, 3, 4, 5], hidden: 2 })
    expect(takeVisible(rows, true)).toEqual({ visible: rows, hidden: 0 })
    expect(takeVisible([1, 2, 3, 4, 5], false)).toEqual({ visible: [1, 2, 3, 4, 5], hidden: 0 })
  })
})

describe('grouping', () => {
  it('groups by the repo in the title, largest group first (ties in reading order), ungrouped last', () => {
    const groups = groupByRepo([
      ops('issues-mirrored', 'frontend#481'),
      ops('issues-mirrored', 'reader#7'),
      ops('issues-mirrored', 'frontend#452'),
      ops('issues-mirrored', 'deanjstone/frontend#9 fix'),
      ops('issues-mirrored', 'example-room/1646 chore: x'),
      ops('issues-mirrored', 'no repo here'),
    ])
    expect(groups.map((group) => [group.label, group.items.length])).toEqual([
      ['frontend', 3],
      ['reader', 1],
      ['example-room', 1],
      ['Other', 1],
    ])
  })

  it('collapses repeated titles into one row with a count', () => {
    const rows = collapseRepeats([ops('sessions', 'Aquila tick (Local)'), ops('sessions', 'Aquila tick (Local)'), ops('sessions', 'Aquila 24 Nov'), ops('sessions', 'Aquila tick (Local)')])
    expect(rows.map((row) => [row.title, row.count])).toEqual([
      ['Aquila tick (Local)', 3],
      ['Aquila 24 Nov', 1],
    ])
  })

  it('groups sessions by the host in brackets, then by the 🏠 or plain title', () => {
    const groups = groupSessionsByHost([
      ops('sessions', 'Aquila tick (self-hosted)'),
      ops('sessions', 'Aquila tick (Local)'),
      ops('sessions', 'Aquila tick (self-hosted standby)'),
      ops('sessions', 'Agentic AI News Analysis — 2026-11-24'),
    ])
    expect(groups.map((group) => group.label)).toEqual(['self-hosted', 'Local', 'self-hosted standby', 'Other'])
  })

  it('groups flagged rows by their [kind] tag', () => {
    const groups = groupFlagged([ops('flagged', '[tool] a'), ops('flagged', '[release] b'), ops('flagged', '[tool] c'), ops('flagged', 'plain')])
    expect(groups.map((group) => [group.label, group.items.length])).toEqual([
      ['tool', 2],
      ['release', 1],
      ['Other', 1],
    ])
  })
})

describe('splitNews: one topic per ## heading', () => {
  it('splits at level-2 headings and keeps text before the first as its own topic', () => {
    const topics = splitNews('Intro line\n\n## 🎯 BLUF\n\n- one\n\n## 🧰 T3 Code\n\n### Act\n\n- two')
    expect(topics.map((topic) => topic.title)).toEqual(['Today', '🎯 BLUF', '🧰 T3 Code'])
    expect(topics[2].source).toBe('### Act\n\n- two')
    expect(topics[1].summary).toBe('one')
  })

  it('returns nothing for an empty news body', () => {
    expect(splitNews('   ')).toEqual([])
  })
})
