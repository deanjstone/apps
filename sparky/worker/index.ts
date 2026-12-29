// The sparky Worker: the host of the built app and of the household dataset.
//
// Every request, assets included, passes through verifyAccess first. Access in front of the
// hostname is the real sign-in; this check means a request that reaches the Worker some other
// way is refused rather than served.

import { AccessDenied, AccessNotConfigured, verifyAccess, type AccessDeps, type AccessEnv } from './access.ts'
import { handleApi, type ApiEnv } from './api.ts'

const DATASET_PATH = '/seed/dataset.json'
const DATASET_KEY = 'seed/dataset.json'

export type Env = AccessEnv &
  ApiEnv & {
    ASSETS: { fetch(request: Request): Promise<Response> }
  }

const refusal = (error: string, status: number, headers: Record<string, string> = {}) =>
  Response.json({ error }, { status, headers: { 'cache-control': 'no-store', ...headers } })

// The real data or a plain 503. Never the invented seed.
async function dataset(env: Env): Promise<Response> {
  try {
    const object = await env.DATA.get(DATASET_KEY)
    if (object === null) return refusal('data_not_loaded', 503)
    return new Response(object.body, {
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
      },
    })
  } catch (error) {
    console.error('sparky: the dataset could not be read', error)
    return refusal('data_unavailable', 503)
  }
}

export async function handle(request: Request, env: Env, deps: AccessDeps = {}): Promise<Response> {
  try {
    await verifyAccess(request, env, deps)
  } catch (error) {
    if (error instanceof AccessNotConfigured) {
      console.error(`sparky: Access is not configured: ${error.message}`)
      return refusal('access_not_configured', 503)
    }
    if (error instanceof AccessDenied) {
      // The reason stays in the log; the caller learns only that it was refused.
      console.warn(`sparky: Access refused a request: ${error.message}`)
      return refusal('unauthorized', 401)
    }
    throw error
  }

  const apiResponse = await handleApi(request, env)
  if (apiResponse !== null) return apiResponse

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return refusal('method_not_allowed', 405, { allow: 'GET, HEAD' })
  }
  if (new URL(request.url).pathname === DATASET_PATH) return dataset(env)
  return env.ASSETS.fetch(request)
}

export default {
  fetch: (request: Request, env: Env) => handle(request, env),
}
