export type CategoryType = 'item' | 'product' | 'both'
export type EntityType = 'item' | 'product'

export interface Location {
  id: string
  user_id: string
  name: string
  parent_id: string | null
  icon: string | null
  created_at: string
}

export interface Category {
  id: string
  user_id: string
  name: string
  type: CategoryType
  created_at: string
}

export interface Item {
  id: string
  user_id: string
  name: string
  category_id: string | null
  location_id: string | null
  serial_number: string | null
  purchase_date: string | null
  purchase_price: number | null
  warranty_date: string | null
  notes: string | null
  created_at: string
  updated_at: string
}

export interface Product {
  id: string
  user_id: string
  name: string
  category_id: string | null
  location_id: string | null
  barcode: string | null
  quantity: number
  unit: string | null
  min_quantity: number | null
  expiry_date: string | null
  notes: string | null
  created_at: string
  updated_at: string
}

export interface ShoppingListEntry {
  id: string
  user_id: string
  product_id: string
  quantity_needed: number
  completed_at: string | null
  created_at: string
}
