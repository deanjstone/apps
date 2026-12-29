import { zipSync, strToU8 } from 'fflate'
import { db } from './db-client'
import { getEntities, getClusters, getChatEntities } from './idb'
import type { ChatNode, Entity, Cluster } from '../types'

function toSlug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)
}

function chatBaseName(chat: ChatNode): string {
  return `${chat.date ? chat.date.slice(0, 10) : 'unknown'}-${toSlug(chat.title)}`
}

// Each chat gets one file name. Chats whose date and title are unique keep the plain name;
// a chat that shares it gets -2, -3, ... in input order, skipping any name already taken.
function chatFileNames(chats: ChatNode[]): Map<string, string> {
  const baseCounts = new Map<string, number>()
  for (const chat of chats) {
    const base = chatBaseName(chat)
    baseCounts.set(base, (baseCounts.get(base) ?? 0) + 1)
  }

  const names = new Map<string, string>()
  const taken = new Set<string>()
  for (const chat of chats) {
    const base = chatBaseName(chat)
    if (baseCounts.get(base) === 1) {
      names.set(chat.id, base)
      taken.add(base)
    }
  }

  const nextSuffix = new Map<string, number>()
  for (const chat of chats) {
    if (names.has(chat.id)) continue
    const base = chatBaseName(chat)
    let suffix = nextSuffix.get(base) ?? 2
    let name = `${base}-${suffix}`
    while (taken.has(name)) {
      suffix++
      name = `${base}-${suffix}`
    }
    nextSuffix.set(base, suffix + 1)
    taken.add(name)
    names.set(chat.id, name)
  }
  return names
}

function entityOkfType(type: string): string {
  const map: Record<string, string> = {
    PER: 'Person',
    ORG: 'Organisation',
    LOC: 'Location',
    TECH: 'Technology',
    PROJECT: 'Project',
    MISC: 'Topic',
  }
  return map[type] ?? 'Topic'
}

function buildEntityDoc(entity: Entity, mentionedInChats: ChatNode[], names: Map<string, string>): string {
  const lines = ['---', `type: ${entityOkfType(entity.type)}`, `name: ${entity.label}`]
  if (entity.aliases.length) lines.push(`aliases: [${entity.aliases.join(', ')}]`)
  lines.push('---')

  const chatLinks = mentionedInChats
    .map(c => `- [[chats/${names.get(c.id) ?? chatBaseName(c)}]]`)
    .join('\n')

  return `${lines.join('\n')}

Mentioned in ${mentionedInChats.length} chat${mentionedInChats.length === 1 ? '' : 's'}.

## Chats

${chatLinks || '_None_'}
`
}

function buildChatDoc(chat: ChatNode, entities: Entity[], cluster: Cluster | undefined): string {
  const date = chat.date ? chat.date.slice(0, 10) : 'unknown'
  const lines = [
    '---',
    'type: AI Conversation',
    `title: "${chat.title.replace(/"/g, '\\"')}"`,
    `date: ${date}`,
    `source: ${chat.source}`,
  ]
  if (chat.tags.length) lines.push(`tags: [${chat.tags.join(', ')}]`)
  lines.push('---')

  const summary = chat.summary ? `\n${chat.summary}\n` : ''

  const entityLinks = entities
    .map(e => `- [[entities/${toSlug(e.label)}]]`)
    .join('\n')

  const clusterSection = cluster
    ? `\n## Cluster\n\n[[clusters/${toSlug(cluster.label)}]]\n`
    : ''

  return `${lines.join('\n')}
${summary}
## Entities

${entityLinks || '_None_'}
${clusterSection}`
}

function buildClusterDoc(cluster: Cluster, chats: ChatNode[], names: Map<string, string>): string {
  const frontmatter = [
    '---',
    'type: Topic Cluster',
    `label: "${cluster.label.replace(/"/g, '\\"')}"`,
    `size: ${chats.length}`,
    '---',
  ].join('\n')

  const chatLinks = chats
    .map(c => `- [[chats/${names.get(c.id) ?? chatBaseName(c)}]]`)
    .join('\n')

  return `${frontmatter}

## Chats

${chatLinks || '_None_'}
`
}

export async function buildOkfBundle(): Promise<Map<string, string>> {
  const [chats, entities, clusters, chatEntityRecords] = await Promise.all([
    db.getAllChats(),
    getEntities(),
    getClusters(),
    getChatEntities(),
  ])

  const chatById = new Map(chats.map(c => [c.id, c]))
  const entityById = new Map(entities.map(e => [e.id, e]))

  const entityChats = new Map<string, string[]>()
  for (const { chatId, entityIds } of chatEntityRecords) {
    for (const eid of entityIds) {
      const list = entityChats.get(eid) ?? []
      list.push(chatId)
      entityChats.set(eid, list)
    }
  }

  const chatCluster = new Map<string, Cluster>()
  for (const cluster of clusters) {
    for (const cid of cluster.chatIds) {
      chatCluster.set(cid, cluster)
    }
  }

  const chatEntitiesMap = new Map<string, string[]>()
  for (const { chatId, entityIds } of chatEntityRecords) {
    chatEntitiesMap.set(chatId, entityIds)
  }

  const files = new Map<string, string>()
  const names = chatFileNames(chats)

  for (const entity of entities) {
    const mentionedChats = (entityChats.get(entity.id) ?? [])
      .map(id => chatById.get(id))
      .filter((c): c is ChatNode => c !== undefined)
    files.set(`entities/${toSlug(entity.label)}.md`, buildEntityDoc(entity, mentionedChats, names))
  }

  files.set(
    'entities/index.md',
    [
      '---', 'type: Index', 'title: Entities', '---', '',
      '# Entities', '',
      ...entities.map(e => `- [[entities/${toSlug(e.label)}]] — ${entityOkfType(e.type)}`),
    ].join('\n')
  )

  for (const chat of chats) {
    const name = names.get(chat.id) ?? chatBaseName(chat)
    const chatEntityIds = chatEntitiesMap.get(chat.id) ?? []
    const chatEntityList = chatEntityIds
      .map(id => entityById.get(id))
      .filter((e): e is Entity => e !== undefined)
    files.set(`chats/${name}.md`, buildChatDoc(chat, chatEntityList, chatCluster.get(chat.id)))
  }

  files.set(
    'chats/index.md',
    [
      '---', 'type: Index', 'title: Chats', '---', '',
      '# Chats', '',
      ...chats.map(c => `- [[chats/${names.get(c.id) ?? chatBaseName(c)}]] — ${c.title}`),
    ].join('\n')
  )

  for (const cluster of clusters) {
    const clusterChats = cluster.chatIds
      .map(id => chatById.get(id))
      .filter((c): c is ChatNode => c !== undefined)
    files.set(`clusters/${toSlug(cluster.label)}.md`, buildClusterDoc(cluster, clusterChats, names))
  }

  files.set(
    'clusters/index.md',
    [
      '---', 'type: Index', 'title: Clusters', '---', '',
      '# Clusters', '',
      ...clusters.map(cl => `- [[clusters/${toSlug(cl.label)}]] — ${cl.chatIds.length} chats`),
    ].join('\n')
  )

  return files
}

export async function downloadOkfBundle(): Promise<void> {
  const files = await buildOkfBundle()

  const zipInput: Record<string, Uint8Array> = {}
  for (const [path, content] of files) {
    zipInput[`okf-bundle/${path}`] = strToU8(content)
  }

  const zipped = zipSync(zipInput, { level: 6 })
  const blob = new Blob([zipped], { type: 'application/zip' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `okf-bundle-${new Date().toISOString().slice(0, 10)}.zip`
  a.click()
  URL.revokeObjectURL(url)
}
