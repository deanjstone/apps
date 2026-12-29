import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { verifyCaller } from './auth'
import { appUrl } from '@/lib/links'

type Env = {
  ENVIRONMENT: string
  SUPABASE_URL: string
  SUPABASE_JWT_SECRET: string
  ALLOWED_USER_IDS?: string
  JOBS_ORIGIN_HOST: string
  CF_ACCESS_CLIENT_ID: string
  CF_ACCESS_CLIENT_SECRET: string
}

// The browser origin of the shell, which calls this Worker.
const ALLOWED_ORIGIN = new URL(appUrl('shell')).origin
// The origin rejects anything else with 400; checking here keeps odd ids off its URL path.
const ROLE_ID = /^[A-Za-z0-9_-]{1,64}$/

const app = new Hono<{ Bindings: Env }>().basePath('/jobs')

app.use(
  '*',
  cors({
    origin: (origin) => (origin === ALLOWED_ORIGIN ? origin : null),
    allowMethods: ['GET'],
    allowHeaders: ['Authorization'],
  }),
)

const methodNotAllowed = (c: { header: (name: string, value: string) => void; json: (body: object, status: 405) => Response }) => {
  c.header('Allow', 'GET')
  return c.json({ error: 'method_not_allowed' }, 405)
}

// Hono serves HEAD from the GET handlers, so HEAD is checked like GET. Other methods
// fall through to the 405 handlers below.
app.use('*', async (c, next) => {
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') return next()
  if (!(await verifyCaller(c.req.header('Authorization'), c.env))) {
    return c.json({ error: 'Unauthorized' }, 401)
  }
  return next()
})

// Fetches `originPath` on the self-hosted roles server through the tunnel, as the Access
// service token. The origin's JSON is returned untouched. An origin 401/403 means the
// service token or tunnel is misconfigured, never that the caller is signed out, and a
// 5xx is the server being down, so both surface as 502.
async function proxy(c: { env: Env; json: (body: object, status: 502 | 503) => Response }, originPath: string): Promise<Response> {
  const { JOBS_ORIGIN_HOST, CF_ACCESS_CLIENT_ID, CF_ACCESS_CLIENT_SECRET } = c.env
  if (!JOBS_ORIGIN_HOST || !CF_ACCESS_CLIENT_ID || !CF_ACCESS_CLIENT_SECRET) {
    return c.json({ error: 'not_configured' }, 503)
  }

  let upstream: Response
  try {
    upstream = await fetch(`https://${JOBS_ORIGIN_HOST}${originPath}`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'CF-Access-Client-Id': CF_ACCESS_CLIENT_ID,
        'CF-Access-Client-Secret': CF_ACCESS_CLIENT_SECRET,
      },
    })
  } catch {
    return c.json({ error: 'origin_unavailable' }, 502)
  }

  if (upstream.status === 401 || upstream.status === 403 || upstream.status >= 500) {
    return c.json({ error: 'origin_unavailable' }, 502)
  }
  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      'Content-Type': upstream.headers.get('Content-Type') ?? 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  })
}

app.get('/roles', (c) => proxy(c, '/roles'))

app.get('/roles/:id', (c) => {
  const id = c.req.param('id')
  if (!ROLE_ID.test(id)) return c.json({ error: 'bad_request' }, 400)
  return proxy(c, `/roles/${id}`)
})

app.all('/roles', methodNotAllowed)
app.all('/roles/:id', methodNotAllowed)

export default app
