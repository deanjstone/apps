import { vi } from 'vitest'

const CHAINABLE_METHODS = [
  'select',
  'insert',
  'upsert',
  'update',
  'delete',
  'eq',
  'in',
  'is',
  'not',
  'order',
  'limit',
  'textSearch',
] as const

export interface QueryResult<T = unknown> {
  data: T | null
  error: { message: string } | null
}

export interface MockQueryBuilder extends PromiseLike<QueryResult> {
  select: ReturnType<typeof vi.fn>
  insert: ReturnType<typeof vi.fn>
  upsert: ReturnType<typeof vi.fn>
  update: ReturnType<typeof vi.fn>
  delete: ReturnType<typeof vi.fn>
  eq: ReturnType<typeof vi.fn>
  in: ReturnType<typeof vi.fn>
  is: ReturnType<typeof vi.fn>
  not: ReturnType<typeof vi.fn>
  order: ReturnType<typeof vi.fn>
  limit: ReturnType<typeof vi.fn>
  textSearch: ReturnType<typeof vi.fn>
  single: ReturnType<typeof vi.fn>
}

export function createQueryBuilder(result: QueryResult, singleResult: QueryResult = result): MockQueryBuilder {
  const builder = {} as MockQueryBuilder

  for (const method of CHAINABLE_METHODS) {
    builder[method] = vi.fn(() => builder)
  }
  builder.single = vi.fn(() => Promise.resolve(singleResult))
  builder.then = (resolve, reject) =>
    Promise.resolve(result).then(resolve, reject)

  return builder
}

export function createSupabaseMock(result: QueryResult, singleResult?: QueryResult) {
  const builder = createQueryBuilder(result, singleResult)
  const from = vi.fn(() => builder)
  const schema = vi.fn(() => ({ from }))
  return { schema, from, builder }
}

/** Returns a fresh builder for each `.from()` call, in order; the last one repeats for any extra calls. */
export function createSupabaseMockSequence(builders: MockQueryBuilder[]) {
  let call = 0
  const from = vi.fn(() => builders[Math.min(call++, builders.length - 1)])
  const schema = vi.fn(() => ({ from }))
  return { schema, from }
}
