// Pure rendering + auth for the notes-export Edge Function. No Deno or
// network imports, so apps/stockade's Vitest suite can exercise it directly.

export interface SnapshotLocation {
  id: string
  name: string
  parent_id: string | null
}

export interface SnapshotCategory {
  id: string
  name: string
}

export interface SnapshotProduct {
  name: string
  category_id: string | null
  location_id: string | null
  quantity: number
  unit: string | null
  min_quantity: number | null
  expiry_date: string | null
}

export interface SnapshotItem {
  name: string
  category_id: string | null
  location_id: string | null
  serial_number: string | null
  warranty_date: string | null
}

export interface SnapshotInput {
  generatedAt: Date
  locations: SnapshotLocation[]
  categories: SnapshotCategory[]
  products: SnapshotProduct[]
  items: SnapshotItem[]
}

const EXPIRY_WINDOW_DAYS = 14
const MS_PER_DAY = 86_400_000
const UNASSIGNED = 'Unassigned'

export function isoWeek(date: Date): { year: number; week: number } {
  // Shift to the Thursday of this ISO week; its calendar year is the ISO year.
  const thursday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
  const dayOfWeek = thursday.getUTCDay() || 7
  thursday.setUTCDate(thursday.getUTCDate() + 4 - dayOfWeek)
  const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1)
  const week = Math.ceil(((thursday.getTime() - yearStart) / MS_PER_DAY + 1) / 7)
  return { year: thursday.getUTCFullYear(), week }
}

function weekLabel(date: Date): string {
  const { year, week } = isoWeek(date)
  return `${year}-W${String(week).padStart(2, '0')}`
}

export function exportFilename(date: Date): string {
  return `inventory-${weekLabel(date)}.md`
}

// Constant-time comparison so response timing doesn't leak the token prefix.
export function isAuthorizedExportToken(provided: string | null, expected: string | undefined): boolean {
  if (!expected || provided === null) return false
  const encoder = new TextEncoder()
  const a = encoder.encode(provided)
  const b = encoder.encode(expected)
  let mismatch = a.length ^ b.length
  for (let index = 0; index < b.length; index++) {
    mismatch |= (a[index] ?? 0) ^ b[index]
  }
  return mismatch === 0
}

function cell(value: string | number | null): string {
  if (value === null) return ''
  return String(value).replace(/\r?\n/g, ' ').replace(/\|/g, '\\|')
}

function withUnit(quantity: number, unit: string | null): string {
  return unit ? `${quantity} ${unit}` : `${quantity}`
}

function locationPaths(locations: SnapshotLocation[]): Map<string, string> {
  const byId = new Map(locations.map(location => [location.id, location]))
  const paths = new Map<string, string>()
  for (const location of locations) {
    const names: string[] = []
    const seen = new Set<string>()
    let current: SnapshotLocation | undefined = location
    while (current && !seen.has(current.id)) {
      seen.add(current.id)
      names.unshift(current.name)
      current = current.parent_id ? byId.get(current.parent_id) : undefined
    }
    paths.set(location.id, names.join(' › '))
  }
  return paths
}

export function renderInventorySnapshot(input: SnapshotInput): string {
  const week = weekLabel(input.generatedAt)
  const paths = locationPaths(input.locations)
  const categoryNames = new Map(input.categories.map(category => [category.id, category.name]))
  const pathOf = (locationId: string | null) => (locationId && paths.get(locationId)) || UNASSIGNED
  const categoryOf = (categoryId: string | null) => (categoryId && categoryNames.get(categoryId)) || null
  const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name)

  const lowStock = input.products
    .filter(product => product.min_quantity !== null && product.quantity <= product.min_quantity)
    .sort(byName)

  const today = input.generatedAt.toISOString().slice(0, 10)
  const expiryCutoff = new Date(input.generatedAt.getTime() + EXPIRY_WINDOW_DAYS * MS_PER_DAY)
    .toISOString()
    .slice(0, 10)
  const expiring = input.products
    .filter((product): product is SnapshotProduct & { expiry_date: string } =>
      product.expiry_date !== null && product.expiry_date <= expiryCutoff)
    .sort((a, b) => a.expiry_date.localeCompare(b.expiry_date) || byName(a, b))

  const lines: string[] = [
    '---',
    'type: inventory-snapshot',
    'source: stockade',
    `week: ${week}`,
    `generated: ${input.generatedAt.toISOString()}`,
    'tags: [stockade, inventory]',
    '---',
    '',
    `# Stockade inventory — ${week}`,
    '',
    `${input.products.length} products · ${input.items.length} items · ${lowStock.length} low stock`,
    '',
    '## Low stock',
    '',
  ]

  if (lowStock.length === 0) lines.push('_None._')
  for (const product of lowStock) {
    const location = product.location_id ? ` · ${pathOf(product.location_id)}` : ''
    lines.push(
      `- ${cell(product.name)} — ${withUnit(product.quantity, product.unit)} ` +
        `(min ${withUnit(product.min_quantity as number, product.unit)})${location}`,
    )
  }

  lines.push('', '## Expiring soon', '')
  if (expiring.length === 0) lines.push(`_Nothing expires in the next ${EXPIRY_WINDOW_DAYS} days._`)
  for (const product of expiring) {
    const expired = product.expiry_date < today ? ' (expired)' : ''
    lines.push(`- ${cell(product.name)} — ${product.expiry_date}${expired}`)
  }

  lines.push('', '## By location', '')

  const groups = new Map<string, { products: SnapshotProduct[]; items: SnapshotItem[] }>()
  const groupFor = (locationId: string | null) => {
    const path = pathOf(locationId)
    const group = groups.get(path) ?? { products: [], items: [] }
    groups.set(path, group)
    return group
  }
  for (const product of input.products) groupFor(product.location_id).products.push(product)
  for (const item of input.items) groupFor(item.location_id).items.push(item)

  if (groups.size === 0) lines.push('_Nothing recorded._')

  const orderedPaths = [...groups.keys()].sort((a, b) =>
    a === UNASSIGNED ? 1 : b === UNASSIGNED ? -1 : a.localeCompare(b))

  for (const path of orderedPaths) {
    const group = groups.get(path)!
    lines.push(`### ${path}`, '')
    if (group.products.length > 0) {
      lines.push('| Product | Qty | Min | Expires | Category |', '| --- | --- | --- | --- | --- |')
      for (const product of group.products.sort(byName)) {
        const min = product.min_quantity === null ? null : withUnit(product.min_quantity, product.unit)
        lines.push(
          `| ${cell(product.name)} | ${cell(withUnit(product.quantity, product.unit))} | ${cell(min)} | ` +
            `${cell(product.expiry_date)} | ${cell(categoryOf(product.category_id))} |`,
        )
      }
      lines.push('')
    }
    if (group.items.length > 0) {
      lines.push('| Item | Category | Serial | Warranty |', '| --- | --- | --- | --- |')
      for (const item of group.items.sort(byName)) {
        lines.push(
          `| ${cell(item.name)} | ${cell(categoryOf(item.category_id))} | ` +
            `${cell(item.serial_number)} | ${cell(item.warranty_date)} |`,
        )
      }
      lines.push('')
    }
  }

  return lines.join('\n').trimEnd() + '\n'
}
