// Fixture inventory for the browser harness: made-up household data only, never the
// owner's. Ids are readable so a failing check names the row.
export const HARNESS_USER_ID = '00000000-0000-4000-8000-000000000001'

type Row = Record<string, unknown>

const stamp = (day: number) => `2026-10-${String(day).padStart(2, '0')}T09:00:00Z`
const owned = (row: Row, day = 1): Row => ({ user_id: HARNESS_USER_ID, created_at: stamp(day), updated_at: stamp(day), ...row })

export const LOCATIONS: Row[] = [
  owned({ id: 'loc-house', name: 'House', parent_id: null, icon: '🏠' }),
  owned({ id: 'loc-kitchen', name: 'Kitchen', parent_id: 'loc-house', icon: '🍳' }),
  owned({ id: 'loc-pantry', name: 'Pantry', parent_id: 'loc-kitchen', icon: null }),
  owned({ id: 'loc-garage', name: 'Garage', parent_id: 'loc-house', icon: null }),
]

export const CATEGORIES: Row[] = [
  owned({ id: 'cat-tools', name: 'Tools', type: 'item' }),
  owned({ id: 'cat-appliances', name: 'Appliances', type: 'item' }),
  owned({ id: 'cat-groceries', name: 'Groceries', type: 'product' }),
  owned({ id: 'cat-cleaning', name: 'Cleaning', type: 'product' }),
  owned({ id: 'cat-batteries', name: 'Batteries', type: 'both' }),
]

export const ITEMS: Row[] = [
  owned({
    id: 'item-drill', name: 'Cordless drill', category_id: 'cat-tools', location_id: 'loc-garage', serial_number: 'DR-20481',
    purchase_date: '2025-03-14', purchase_price: 189, warranty_date: '2028-03-14', notes: 'Two batteries in the case',
  }, 5),
  owned({
    id: 'item-mixer', name: 'Stand mixer', category_id: 'cat-appliances', location_id: 'loc-kitchen', serial_number: null,
    purchase_date: '2024-11-29', purchase_price: 449.95, warranty_date: null, notes: null,
  }, 4),
  owned({
    id: 'item-ladder', name: 'Step ladder', category_id: 'cat-tools', location_id: 'loc-garage', serial_number: null,
    purchase_date: null, purchase_price: null, warranty_date: null, notes: null,
  }, 3),
]

export const PRODUCTS: Row[] = [
  owned({
    id: 'prod-rice', name: 'Jasmine rice', category_id: 'cat-groceries', location_id: 'loc-pantry', barcode: '9310000000011',
    quantity: 1, unit: 'kg', min_quantity: 2, expiry_date: '2027-02-01', notes: null,
  }, 3),
  owned({
    id: 'prod-oil', name: 'Olive oil', category_id: 'cat-groceries', location_id: 'loc-pantry', barcode: null,
    quantity: 3, unit: 'bottles', min_quantity: 1, expiry_date: null, notes: 'Cold pressed',
  }, 4),
  owned({
    id: 'prod-aa', name: 'AA batteries', category_id: 'cat-batteries', location_id: 'loc-garage', barcode: '9310000000028',
    quantity: 2, unit: 'pack', min_quantity: 4, expiry_date: '2026-11-10', notes: null,
  }, 5),
  owned({
    id: 'prod-tablets', name: 'Dishwasher tablets', category_id: 'cat-cleaning', location_id: 'loc-kitchen', barcode: null,
    quantity: 30, unit: null, min_quantity: null, expiry_date: null, notes: null,
  }, 6),
]

export const SHOPPING_LIST: Row[] = [
  owned({ id: 'shop-rice', product_id: 'prod-rice', quantity_needed: 2, completed_at: null }, 7),
  owned({ id: 'shop-aa', product_id: 'prod-aa', quantity_needed: 4, completed_at: null }, 8),
  owned({ id: 'shop-oil', product_id: 'prod-oil', quantity_needed: 1, completed_at: stamp(9) }, 6),
]

export const FIXTURE_TABLES: Record<string, Row[]> = {
  locations: LOCATIONS,
  categories: CATEGORIES,
  items: ITEMS,
  products: PRODUCTS,
  shopping_list: SHOPPING_LIST,
  attachments: [],
}
