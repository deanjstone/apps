import type { ExposureDiff, ExposureItem } from './exposure'
import { exposureUnchanged } from './exposure'
import type { Attributes, Plan, ResourceChange } from './types'

// The plan as Markdown, for a PR comment and the job summary. Times are in DISPLAY_TIME_ZONE (UTC when unset).

export interface RenderContext {
  capturedAt: string
  warnings: string[]
  exposure: ExposureItem[]
  // Absent when there was no base registry to compare with; `exposureNote` says why.
  exposureDiff?: ExposureDiff
  exposureNote?: string
}

export const displayTime = (iso: string): string => {
  const parts = new Intl.DateTimeFormat('en-AU', {
    timeZone: process.env.DISPLAY_TIME_ZONE || 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short',
  }).formatToParts(new Date(iso))
  const part = (type: string): string => parts.find((entry) => entry.type === type)?.value ?? ''
  return `${part('day')} ${part('month')} ${part('year')}, ${part('hour')}:${part('minute')} ${part('timeZoneName')}`
}

const cell = (value: string): string => value.replaceAll('|', '\\|').replaceAll('\n', ' ')
const attributes = (value: Attributes | undefined): string =>
  value === undefined ? '' : Object.entries(value).map(([field, item]) => `${field}: ${String(item)}`).join(', ')
const count = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`

const changeTable = (heading: string, changes: ResourceChange[], describe: (change: ResourceChange) => string): string[] =>
  changes.length === 0
    ? []
    : [
        `### ${heading}`,
        '',
        '| Kind | Key | Entry | Change |',
        '|---|---|---|---|',
        ...changes.map((change) => `| ${change.kind} | ${cell(change.key)} | ${cell(change.entry)} | ${cell(describe(change))} |`),
        '',
      ]

const exposureSection = (context: RenderContext): string[] => {
  const lines = ['### Exposure list', '', 'Everything declared as not owner-only (`edge/exposed.yaml`).', '']
  if (context.exposureDiff !== undefined) {
    const diff = context.exposureDiff
    if (exposureUnchanged(diff)) {
      lines.push('Exposure list changes: none.', '')
    } else {
      lines.push('**Exposure list changes:**', '')
      for (const item of diff.added) lines.push(`- Added: ${item.key} (${item.summary})`)
      for (const item of diff.removed) lines.push(`- Removed: ${item.key} (${item.summary})`)
      for (const item of diff.changed) lines.push(`- Changed: ${item.key}: ${item.from} → ${item.to}`)
      lines.push('')
    }
  } else if (context.exposureNote !== undefined) {
    lines.push(`Exposure list changes: not shown (${context.exposureNote}).`, '')
  }
  if (context.exposure.length === 0) {
    lines.push('Current list: empty. Nothing is public, app-managed or bypassing Access.')
  } else {
    lines.push('Current list:', '', ...context.exposure.map((item) => `- ${item.key}: ${item.summary}`))
  }
  lines.push('')
  return lines
}

export const renderPlan = (plan: Plan, context: RenderContext): string => {
  const lines = ['## Edge plan', '', `Live Cloudflare was read ${displayTime(context.capturedAt)}. Read-only: nothing was changed.`, '']
  for (const warning of context.warnings) lines.push(`> Warning: ${warning}`, '')

  if (plan.errors.length > 0) {
    lines.push(
      `**No plan: ${count(plan.errors.length, 'error')}.** A plan from an invalid registry or snapshot cannot be trusted, so nothing is proposed.`,
      '',
      '| Code | File | Subject | Message |',
      '|---|---|---|---|',
      ...plan.errors.map((error) => `| ${error.code} | ${error.file} | ${cell(error.subject)} | ${cell(error.message)} |`),
      '',
    )
    lines.push(...exposureSection(context))
    return `${lines.join('\n')}\n`
  }

  lines.push(
    `**${count(plan.creates.length, 'create')}, ${count(plan.updates.length, 'update')}, ${count(plan.deletes.length, 'delete')}** · ${count(plan.drift.length, 'drift item')} left alone`,
    '',
  )
  const changed = plan.creates.length + plan.updates.length + plan.deletes.length
  if (changed === 0) lines.push('Nothing to apply: live Cloudflare already matches the registry.', '')
  lines.push(...changeTable('Creates', plan.creates, (change) => attributes(change.to)))
  lines.push(...changeTable('Updates', plan.updates, (change) => `${attributes(change.from)} → ${attributes(change.to)}`))
  lines.push(...changeTable('Deletes', plan.deletes, (change) => `removes ${attributes(change.from)}`))

  if (plan.drift.length > 0) {
    lines.push(
      '### Drift (live resources the registry does not ask for; never changed or deleted)',
      '',
      '| Kind | Key | Why | Live |',
      '|---|---|---|---|',
      ...plan.drift.map((item) => `| ${item.kind} | ${cell(item.key)} | ${item.reason} | ${cell(attributes(item.live))} |`),
      '',
    )
  }
  if (plan.aliases.length > 0) {
    lines.push(
      '### Aliases',
      '',
      '| Host | Canonical | Last hit | Days quiet | Callers left | Safe to retire |',
      '|---|---|---|---|---|---|',
      ...plan.aliases.map(
        (alias) =>
          `| ${alias.host} | ${alias.canonical} | ${alias.lastHit === null ? 'none in window' : displayTime(alias.lastHit)} | ${alias.daysQuiet ?? 'unknown'} | ${alias.callersLeft} | ${alias.safeToRetire ? 'yes' : 'no'} |`,
      ),
      '',
    )
  }
  lines.push(...exposureSection(context))
  return `${lines.join('\n')}\n`
}
