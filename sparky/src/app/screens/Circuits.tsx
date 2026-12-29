import { circuitCards } from "../../domain/metrics.ts";
import { billQuarterAt } from "../../domain/periods.ts";
import { formatDay } from "../../domain/time.ts";
import { CIRCUITS, type CircuitId } from "../../domain/types.ts";
import { sortCircuitsByLabel } from "../circuit-order.ts";
import { Sparkline } from "../components/charts.tsx";
import { BackLink, Card, Change } from "../components/ui.tsx";
import { useApp } from "../data.tsx";
import { fmtKwh, fmtShare } from "../format.ts";
import { href } from "../router.ts";
import { channelColor, channelLabel, labelsFor } from "../settings.ts";
import { History } from "./History.tsx";

export function Circuits({ circuit }: { circuit: string | null }) {
  const { model, today, settings } = useApp();

  if (circuit && (CIRCUITS as readonly string[]).includes(circuit)) {
    const id = circuit as CircuitId;
    return (
      <div className="flex flex-col gap-3">
        <BackLink href={href("circuits")}>All circuits</BackLink>
        <h2 className="text-xl font-semibold">{channelLabel(settings, id)}</h2>
        <History channel={id} />
      </div>
    );
  }

  const quarter = billQuarterAt(today, model.bills) ?? billQuarterAt(model.lastDay, model.bills);
  if (!quarter) return <p className="text-muted-foreground">No bill period to show yet.</p>;
  const cards = circuitCards(model, quarter);
  const order = sortCircuitsByLabel(CIRCUITS, labelsFor(settings));
  const sorted = order.map((id) => cards.find((card) => card.id === id)!);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        This bill period so far ({formatDay(quarter.start, false)} – {formatDay(quarter.end)}), against the same days last year.
      </p>
      <ul className="flex flex-col gap-3">
        {sorted.map((card) => (
          <li key={card.id}>
            <a href={href("circuits", card.id)} aria-label={`${channelLabel(settings, card.id)}: open its chart`}>
              <Card className="flex items-center justify-between gap-3 active:bg-muted">
                <div className="flex min-w-0 flex-col gap-1">
                  <p className="flex items-center gap-2 font-semibold">
                    <span className="inline-block size-3 shrink-0 rounded-sm" style={{ background: channelColor(card.id) }} />
                    <span className="truncate">{channelLabel(settings, card.id)}</span>
                  </p>
                  <p className="tabular text-2xl font-semibold leading-tight">
                    {fmtKwh(card.kwhPerDay)} <span className="text-sm font-medium text-muted-foreground">kWh a day</span>
                  </p>
                  <p className="tabular text-sm text-muted-foreground">{fmtShare(card.percent)} of the house</p>
                  <p className="text-sm">
                    <Change value={card.changePct} />
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <Sparkline values={card.spark} color={channelColor(card.id)} width={96} height={40} />
                  <span className="text-xs text-muted-foreground">Last 30 days</span>
                </div>
              </Card>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
