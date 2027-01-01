import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { isAuthorizedCaller, telegramCode } from './guard.ts'

interface Product {
  id: string
  user_id: string
  name: string
  quantity: number
  unit: string | null
  min_quantity: number
}

Deno.serve(async (req: Request) => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')!
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

  // The platform's verify_jwt only proves a valid Supabase key, and the anon key is a
  // valid key. Only a service-role caller (the daily pg_cron job) may trigger the alert.
  if (!isAuthorizedCaller(req.headers.get('Authorization'), serviceRoleKey)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const telegramToken = Deno.env.get('TELEGRAM_BOT_TOKEN')
  const chatId = Deno.env.get('TELEGRAM_CHAT_ID')

  if (!telegramToken || !chatId) {
    return new Response(
      JSON.stringify({ error: 'Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } },
    )
  }

  // Use service-role Supabase client to query all users' products
  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    db: { schema: 'stockade' },
  })

  // PostgREST supports column-to-column comparison via the `cs` hint is not available,
  // so we fetch rows with min_quantity set and filter in-process,
  // OR we use a raw SQL query via supabase.rpc or the REST SQL endpoint.
  // Simplest correct approach: fetch candidates (min_quantity IS NOT NULL) ordered by name,
  // then filter quantity <= min_quantity in JavaScript.
  // This is safe because "min_quantity IS NOT NULL" already limits the set.
  const { data, error } = await supabase
    .from('products')
    .select('id, user_id, name, quantity, unit, min_quantity')
    .not('min_quantity', 'is', null)
    .order('name')

  if (error) {
    console.error('Supabase query error:', error)
    return new Response(JSON.stringify({ error: 'Query failed', detail: error.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  const allLowStock: Product[] = (data ?? []).filter(
    (p) => p.quantity <= p.min_quantity,
  ) as Product[]

  if (allLowStock.length === 0) {
    return new Response(JSON.stringify({ ok: true, sent: 0 }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  // Group by user_id
  const byUser = new Map<string, Product[]>()
  for (const product of allLowStock) {
    const group = byUser.get(product.user_id) ?? []
    group.push(product)
    byUser.set(product.user_id, group)
  }

  // Name and unit are user input sent as HTML: the name is set in code, so a pasted URL
  // stays text, and the unit is escaped inside it.
  function formatProduct(p: Product): string {
    const unit = p.unit ? ` ${telegramCode(p.unit)}` : ''
    const qty = `${p.quantity}${unit}`
    const min = `${p.min_quantity}${unit}`
    return `• ${telegramCode(p.name)}: ${qty} (min ${min})`
  }

  const telegramApiUrl = `https://api.telegram.org/bot${telegramToken}/sendMessage`
  let sent = 0

  for (const [userId, userProducts] of byUser) {
    try {
      const lines = userProducts.map(formatProduct).join('\n')
      const text = `🔴 Stockade — Low Stock Alert\n\n${lines}`

      const tgResponse = await fetch(telegramApiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          parse_mode: 'HTML',
        }),
      })

      if (!tgResponse.ok) {
        const tgBody = await tgResponse.text()
        console.error(`Telegram send failed for user ${userId}:`, tgBody)
      } else {
        sent++
      }
    } catch (err) {
      console.error(`Error sending alert for user ${userId}:`, err)
    }
  }

  return new Response(JSON.stringify({ ok: true, sent }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
})
