import type { Session, User } from '@supabase/supabase-js'

export function sessionFor(id: string, overrides: Partial<User> = {}): Session {
  return {
    access_token: 'access-token',
    refresh_token: 'refresh-token',
    expires_in: 3600,
    token_type: 'bearer',
    user: {
      id,
      aud: 'authenticated',
      app_metadata: {},
      user_metadata: {},
      created_at: '2026-01-01T00:00:00Z',
      email: 'owner@example.com',
      ...overrides,
    },
  }
}
