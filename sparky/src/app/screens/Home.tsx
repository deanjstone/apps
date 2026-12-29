import { projectBill, quarterToDate } from "../../domain/metrics.ts";
import { billQuarterAt, periodDays } from "../../domain/periods.ts";
import { formatDay, formatInstant } from "../../domain/time.ts";
import type { CircuitId } from "../../domain/types.ts";
import { Change, Card } from "../components/ui.tsx";
import { useApp } from "../data.tsx";
import { fmtKwh, fmtMoney, fmtShare } from "../format.ts";
import { href } from "../router.ts";
import { channelColor, channelLabel, labelsFor } from "../settings.ts";
import { sortCircuitsByLabel } from "../circuit-order.ts";
import { CIRCUITS } from "../../domain/types.ts";

function Tile({ label, value, children }: { label: string; value: string; children: React.ReactNode }) {
  return (
    <Card className="flex min-h-36 flex-col justify-between gap-2 p-3.5 max-[360px]:p-3">
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p className="tabular text-2xl font-semibold leading-tight max-[360px]:text-xl">{value}</p>
      <div className="text-xs leading-snug">{children}</div>
    </Card>
  );
}

export function Home() {
  const { model, now, today, settings } = useApp();
  const quarter = billQuarterAt(today, model.bills) ?? billQuarterAt(model.lastDay, model.bills);
  if (!quarter) return <p className="text-muted-foreground">No bill period to show yet.</p>;

  const toDate = quarterToDate(model, quarter);
  const projection = projectBill(model, quarter);
  const days = periodDays(quarter);
  const ageHours = (now - model.dataEnd) / 3600;
  const stale = ageHours > settings.staleHours;
  const lastYearPerDay = toDate.lastYearKwh !== null && toDate.elapsedDays > 0 ? toDate.lastYearKwh / toDate.elapsedDays : null;
  const peak = Math.max(...toDate.channels.map((channel) => channel.kwh), 0.001);
  const wholeDays = Math.max(1, Math.ceil(toDate.elapsedDays));

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-sm text-muted-foreground">
          Bill period {formatDay(quarter.start, false)} – {formatDay(quarter.end)}
        </p>
        <p className="text-sm text-muted-foreground">
          Day {wholeDays} of {days}, compared with the same days last year
        </p>
      </div>

      <section aria-label="How you're tracking" className="grid grid-cols-2 gap-3">
        <Tile label="kWh a day so far" value={fmtKwh(toDate.kwhPerDay)}>
          <span className="text-muted-foreground">
            {lastYearPerDay === null ? "No figure for last year" : `Last year: ${fmtKwh(lastYearPerDay)} a day`}
          </span>
        </Tile>
        <Tile label="$ so far" value={toDate.cost === null ? "—" : fmtMoney(toDate.cost)}>
          <span className="text-muted-foreground">Before credits, bill days at the amount due</span>
        </Tile>
        <Tile label="Projected bill" value={projection ? fmtMoney(projection.amount, 0) : "—"}>
          <span className="text-muted-foreground">
            {projection?.billed ? "The bill for this period" : "If the days so far carry on, before any discount"}
            {projection && !projection.billed && <sup>&nbsp;*</sup>}
          </span>
        </Tile>
        <Tile label="kWh so far, vs last year" value={fmtKwh(toDate.kwh, 0)}>
          <Change value={toDate.changePct} suffix={toDate.lastYearKwh === null ? "" : `(${fmtKwh(toDate.lastYearKwh, 0)} last year)`} />
        </Tile>
      </section>

      <section aria-labelledby="split-heading">
        <h2 id="split-heading" className="mb-2 text-base font-semibold">
          Where the power goes
        </h2>
        <ul className="flex flex-col gap-1.5">
          {sortCircuitsByLabel(CIRCUITS, labelsFor(settings))
            .map((id) => toDate.channels.find((channel) => channel.id === id)!)
            .map((channel) => (
            <li key={channel.id}>
              <a
                href={href("circuits", channel.id)}
                className="flex min-h-12 flex-col justify-center gap-1 rounded-lg px-1 py-1.5 active:bg-muted"
              >
                <span className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="font-medium">{channelLabel(settings, channel.id as CircuitId)}</span>
                  <span className="tabular text-muted-foreground">
                    {fmtKwh(channel.kwh, 0)} kWh · {fmtShare(channel.percent)}
                  </span>
                </span>
                <span className="block h-3 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
                  <span
                    className="block h-full rounded-full"
                    style={{ width: `${(channel.kwh / peak) * 100}%`, background: channelColor(channel.id) }}
                  />
                </span>
              </a>
            </li>
          ))}
        </ul>
      </section>

      <p
        role={stale ? "status" : undefined}
        className={`rounded-lg px-3 py-2 text-sm ${stale ? "bg-warning/15 font-medium text-warning" : "text-muted-foreground"}`}
      >
        Monitor data to {formatInstant(model.dataEnd)}
        {stale && " — older than usual"}
      </p>

      {projection && !projection.billed && (
        <p className="text-xs text-muted-foreground">
          * The projected bill is usage plus supply, before any discount, so it can come out higher than your bill. Early in a bill period it is a
          rough guide: only {Math.floor(toDate.elapsedDays)} days of {days} are in.
        </p>
      )}
    </div>
  );
}
