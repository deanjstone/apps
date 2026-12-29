// The home electricity rate, which costs a home charge nobody typed a cost for.
// A rate change adds a row and never edits one, so an earlier charge keeps its price. Usage
// charge only, GST included: the daily supply charge is the home's, not the car's.

export type HomeTariff = { from: string; centsPerKwh: number; currency: string }

export const HOME_TARIFFS: readonly HomeTariff[] = [
  // General usage, no peak or off-peak.
  { from: '2000-01-01T00:00:00+00:00', centsPerKwh: 30, currency: 'AUD' },
]

// The rate in force when a charge started, or null for one older than every row.
export function homeTariffAt(startedAt: string, tariffs: readonly HomeTariff[] = HOME_TARIFFS): HomeTariff | null {
  const at = Date.parse(startedAt)
  let inForce: HomeTariff | null = null
  for (const tariff of tariffs) {
    const from = Date.parse(tariff.from)
    if (from <= at && (inForce === null || from > Date.parse(inForce.from))) inForce = tariff
  }
  return inForce
}
