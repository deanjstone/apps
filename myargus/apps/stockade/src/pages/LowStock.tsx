import { useEffect, useState } from 'react'
import { PackageCheckIcon } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { currentUserId } from '../lib/shared'
import { useRealtimeRefresh } from '../lib/realtime'
import EntityPhoto from '../components/EntityPhoto'
import type { Product } from '../lib/types'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { PageHeader } from '@/components/page-header'
import { EmptyPage } from '@/components/empty-page'
import { CardList, CardListGroup, CardListItem } from '@/components/ui/card-list'

function isExpiringSoon(expiryDate: string | null): boolean {
  if (!expiryDate) return false
  const cutoff = new Date()
  cutoff.setDate(cutoff.getDate() + 30)
  return new Date(expiryDate) <= cutoff
}

type AddState = 'idle' | 'adding' | 'added' | 'on-list'

function LowStockCard({ product, initialState }: { product: Product; initialState: AddState }) {
  const [state, setState] = useState<AddState>(initialState)
  const [error, setError] = useState<string | null>(null)

  const minQty = product.min_quantity ?? 0
  const unit = product.unit ? ` ${product.unit}` : ''

  async function handleAdd() {
    setState('adding')
    setError(null)

    const userId = await currentUserId()
    if (!userId) {
      setState('idle')
      setError('Not signed in')
      return
    }
    const quantityNeeded = Math.round(Math.max(1, minQty - product.quantity) * 100) / 100
    const { error: err } = await supabase
      .from('shopping_list')
      .insert({ user_id: userId, product_id: product.id, quantity_needed: quantityNeeded })

    if (err) {
      setState('idle')
      setError(err.message)
      return
    }
    setState('added')
  }

  const disabled = state !== 'idle'
  const label =
    state === 'on-list' ? 'On list ✓' : state === 'adding' ? 'Adding…' : state === 'added' ? 'Added ✓' : 'Add to list'

  return (
    <CardListItem
      title={<>
        <EntityPhoto
          entityType="product"
          entityId={product.id}
          alt={product.name}
          className="mr-2 inline-flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted align-middle text-muted-foreground"
        >
          <svg className="size-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.5"
              d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10"
            />
          </svg>
        </EntityPhoto>
        {product.name}
      </>}
      status={isExpiringSoon(product.expiry_date) ? <Badge variant="warning">Expires soon</Badge> : undefined}
      branch={error ? <span className="text-destructive">{error}</span> : undefined}
      check={<span className="font-semibold text-destructive">{product.quantity} / {minQty}{unit}</span>}
      time={
        <Button type="button" size="sm" variant={disabled ? 'secondary' : 'default'} onClick={handleAdd} disabled={disabled}>
          {label}
        </Button>
      }
    />
  )
}

export default function LowStock() {
  const [products, setProducts] = useState<Product[]>([])
  const [onListIds, setOnListIds] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useRealtimeRefresh(['products', 'shopping_list'], () => setReloadKey(k => k + 1))

  useEffect(() => {
    let active = true

    async function load() {
      const [productsResult, listResult] = await Promise.all([
        supabase
          .from('products')
          .select('*')
          .not('min_quantity', 'is', null)
          .order('name'),
        supabase.from('shopping_list').select('product_id').is('completed_at', null),
      ])

      if (!active) return

      if (productsResult.error) {
        setError(productsResult.error.message)
        setLoading(false)
        return
      }

      // PostgREST compares a column with a literal, not with another column, so
      // the at-or-below-minimum check runs here instead of in the query.
      setProducts(
        (productsResult.data ?? []).filter(
          (p: Product) => p.min_quantity !== null && p.quantity <= p.min_quantity,
        ),
      )
      setOnListIds(
        new Set((listResult.data ?? []).map((r: { product_id: string }) => r.product_id)),
      )
      setLoading(false)
    }

    void load()
    return () => {
      active = false
    }
  }, [reloadKey])

  return (
    <div>
      <PageHeader className="mb-6" title="Low Stock" />

      {loading ? (
        <p className="text-muted-foreground">Loading…</p>
      ) : error ? (
        <p className="text-destructive">Failed to load products: {error}</p>
      ) : products.length === 0 ? (
        <EmptyPage
          icon={<PackageCheckIcon />}
          title="No low-stock products"
          description="You're all stocked up."
        />
      ) : (
        <CardList>
          <CardListGroup heading="Low stock" count={products.length}>
            {products.map(product => (
              <LowStockCard
                // Keyed on list membership too: the card's button state is seeded once
                // from initialState, so a remote add or removal needs a remount.
                key={`${product.id}:${onListIds.has(product.id)}`}
                product={product}
                initialState={onListIds.has(product.id) ? 'on-list' : 'idle'}
              />
            ))}
          </CardListGroup>
        </CardList>
      )}
    </div>
  )
}
