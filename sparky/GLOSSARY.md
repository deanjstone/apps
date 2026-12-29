# sparky

An electricity monitor for one site. It sets metered usage from the Emporia monitor beside the retailer's bills, so the reader can see how it is tracking.

## Periods

**Bill period**:
The billing period of one retailer bill: a quarter with the first retailer, a month with the second. sparky's default period; "this bill period" means the bill period in progress.
_Avoid_: Calendar quarter, billing cycle

**Same period last year**:
The stretch of last year that lines up with a given period, used as the comparison baseline everywhere.
_Avoid_: Last year, prior period, YoY period

## Usage

**Circuit**:
One clamped circuit on the Emporia monitor (Circuit 1, 2 or 3), known by a label the household gives it. Lists, bars and keys show circuits A to Z by that label, never by usage.
_Avoid_: Channel, CT, breaker

**Rest of house**:
Usage on the monitor's mains clamp, which measures a feed the circuits do not share. It is counted beside the circuits, never by subtracting them.
_Avoid_: Other, unmonitored, remainder, mains minus circuits

**House total**:
All metered usage: rest of house plus every circuit.
_Avoid_: Mains, whole-house reading

**Monitor gap**:
A stretch where the Emporia monitor was offline, so its readings are missing even where the export shows zeros or a value repeated unchanged.
_Avoid_: Outage, zero hours, dropout

**Gap estimate**:
Usage filled into a monitor gap from the bill covering it, counted in totals and cost but never drawn as a reading.
_Avoid_: Interpolation, backfill

## Bills

**Bill**:
One retailer bill for a bill period: amount due, usage and the credits applied.
_Avoid_: Invoice, statement

**Billed usage**:
The kWh a bill charges for, as printed: a total, and where the bill prints them, its lines (general, peak, off-peak), each with the dates it covers when the bill changes plan part way. Where nobody entered it, it is unknown, never worked out from the monitor.
_Avoid_: Metered usage, monitor usage

**Part-finished interval**:
The last interval of an export, which may have stopped before the interval did. A complete interval always beats it.
_Avoid_: Partial hour, incomplete reading

**Tariff**:
The usage rate per kWh (with an off-peak rate on some plans) and supply charge per day in force from a given date, until the next one starts.
_Avoid_: Plan, rate card, pricing

**Credits**:
Rebates and other amounts taken off a bill.
_Avoid_: Discounts, concessions

**Projected bill**:
The amount the bill in progress is expected to come to, including credits repeated from the previous bill.
_Avoid_: Forecast, estimate

**Bill match**:
How closely the monitor's usage for a bill period agrees with the usage on the bill. A bill with no billed usage has none.
_Avoid_: Accuracy, reconciliation
