import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { generateToken, hashToken } from '../lib/api-tokens'

// Share-sheet tokens. The browser mints the token and stores only its
// digest; the plaintext is returned once, for the Shortcut. Revoking keeps the
// row so Settings can show what was revoked and when it was last used.

export interface ApiToken {
  id: string
  name: string
  created_at: string
  last_used_at: string | null
  revoked_at: string | null
}

const TOKEN_SELECT = 'id, name, created_at, last_used_at, revoked_at'

export function useApiTokens(userId: string) {
  const [tokens, setTokens] = useState<ApiToken[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    supabase
      .schema('reader')
      .from('api_tokens')
      .select(TOKEN_SELECT)
      .order('created_at', { ascending: false })
      .then(({ data, error: loadError }) => {
        if (loadError) setError(loadError.message)
        else setTokens((data ?? []) as ApiToken[])
        setLoading(false)
      })
  }, [])

  async function createToken(name: string): Promise<{ token: string; row: ApiToken }> {
    const token = generateToken()
    const token_hash = await hashToken(token)

    const { data, error: insertError } = await supabase
      .schema('reader')
      .from('api_tokens')
      .insert({ user_id: userId, name, token_hash })
      .select(TOKEN_SELECT)
      .single()

    if (insertError) throw insertError
    const row = data as ApiToken
    setTokens(prev => [row, ...prev])
    return { token, row }
  }

  async function revokeToken(id: string) {
    const revoked_at = new Date().toISOString()
    const { error: revokeError } = await supabase
      .schema('reader')
      .from('api_tokens')
      .update({ revoked_at })
      .eq('id', id)
    if (revokeError) throw revokeError
    setTokens(prev => prev.map(token => token.id === id ? { ...token, revoked_at } : token))
  }

  return { tokens, loading, error, createToken, revokeToken }
}
