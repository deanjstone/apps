import { describe, expect, it } from 'vitest'
import { HOME_TARIFFS, homeTariffAt, type HomeTariff } from './tariff'

const firstRateMilliseconds = Date.parse(HOME_TARIFFS[0].from)
const isoAt = (milliseconds: number) => new Date(milliseconds).toISOString()
const oneDay = 86_400_000

describe('homeTariffAt', () => {
  it('has the rate of the first row during its first day', () => {
    expect(homeTariffAt(isoAt(firstRateMilliseconds + 9 * 3_600_000))).toMatchObject({ centsPerKwh: 30, currency: 'AUD' })
  })

  it('starts at the first row, and not a moment before', () => {
    expect(homeTariffAt(isoAt(firstRateMilliseconds - 1))).toBeNull()
    expect(homeTariffAt(isoAt(firstRateMilliseconds))?.centsPerKwh).toBe(30)
  })

  it('takes the latest row in force, so a later rate does not reprice earlier charges', () => {
    const later: HomeTariff = { from: isoAt(firstRateMilliseconds + oneDay), centsPerKwh: 31, currency: 'AUD' }
    const tariffs = [later, ...HOME_TARIFFS]
    expect(homeTariffAt(isoAt(firstRateMilliseconds + oneDay - 1), tariffs)?.centsPerKwh).toBe(30)
    expect(homeTariffAt(isoAt(firstRateMilliseconds + oneDay), tariffs)?.centsPerKwh).toBe(31)
  })
})
