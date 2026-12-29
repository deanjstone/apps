import { useId, useState } from "react";
import { hasPartlyRatedBill, historySeries, noRateNote, type Metric } from "../../domain/metrics.ts";
import { customRange, presetPeriod, stepPeriod, type Preset } from "../../domain/periods.ts";
import { dayParts, dayToIso, formatDay, formatWeekday, isoToDay, type Day } from "../../domain/time.ts";
import { CIRCUITS, type CircuitId, type Period } from "../../domain/types.ts";
import { BarChart, HatchDefs } from "../components/charts.tsx";
import { Card, Change, Segmented } from "../components/ui.tsx";
import { useApp } from "../data.tsx";
import { fmtKwh, fmtMoney } from "../format.ts";
import { channelColor, channelLabel } from "../settings.ts";

const PRESETS: Array<{ value: Preset; label: string }> = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "quarter", label: "Bill period" },
  { value: "year", label: "Year" },
  { value: "custom", label: "Custom" },
];

/** History opens on $; the kWh choice stays one tap away. */
export const DEFAULT_METRIC: Metric = "cost";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const describe = (preset: Preset, period: Period): string => {
  switch (preset) {
    case "day":
      return `${formatWeekday(period.start)} ${formatDay(period.start)}`;
    case "month": {
      const { year, month } = dayParts(period.start);
      return `${MONTHS[month - 1]} ${year}`;
    }
    case "year":
      return String(dayParts(period.start).year);
    default:
      return `${formatDay(period.start, dayParts(period.start).year !== dayParts(period.end).year)} – ${formatDay(period.end)}`;
  }
};

export function History({ channel, startPreset = "quarter" }: { channel?: CircuitId; startPreset?: Preset }) {
  const { model, today, settings } = useApp();
  const limit = Math.max(today, model.lastDay);
  const [preset, setPreset] = useState<Preset>(startPreset);
  const [anchor, setAnchor] = useState<Day>(Math.min(today, model.lastDay));
  const [custom, setCustom] = useState<Period>({ start: Math.max(model.firstDay, model.lastDay - 29), end: model.lastDay });
  const [metric, setMetric] = useState<Metric>(DEFAULT_METRIC);
  const legendHatch = useId().replace(/:/g, "");

  const period = preset === "custom" ? custom : presetPeriod(preset, anchor, model.bills, model.firstDay);
  const previous = stepPeriod(preset, period, -1, model.bills, model.firstDay);
  const next = stepPeriod(preset, period, 1, model.bills, model.firstDay);
  const canGoBack = previous.start < period.start && previous.end >= model.firstDay;
  const canGoForward = next.start <= limit;

  const choosePreset = (value: Preset) => {
    if (value === "custom") setCustom(period);
    else setAnchor(Math.max(period.start, Math.min(period.end, today, model.lastDay)));
    setPreset(value);
  };
  const step = (direction: 1 | -1) => {
    const target = direction === 1 ? next : previous;
    if (preset === "custom") setCustom(target);
    else setAnchor(target.start);
  };

  const series = historySeries(model, preset, period, metric, channel);
  const color = channelColor(channel ?? "all");
  let estimated = 0;
  for (let day = period.start; day <= period.end; day += 1) {
    const stat = model.days.get(day);
    if (!stat) continue;
    for (const id of channel ? [channel] : CIRCUITS) estimated += stat.estimate[id];
  }
  const total = series.total;
  const subject = channel ? channelLabel(settings, channel) : "The whole house";
  const hasGap = series.points.some((point) => point.kind === "gap");

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Period">
          {PRESETS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={preset === option.value}
              onClick={() => choosePreset(option.value)}
              className={`min-h-9 rounded-full border px-3.5 text-sm font-medium ${
                preset === option.value ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        {preset === "custom" && (
          <div className="flex items-center gap-2 text-sm">
            <label className="flex flex-1 flex-col gap-1">
              <span className="text-muted-foreground">From</span>
              <input
                type="date"
                value={dayToIso(custom.start)}
                min={dayToIso(model.firstDay)}
                max={dayToIso(limit)}
                onChange={(event) => event.target.value && setCustom(customRange(isoToDay(event.target.value), custom.end))}
                className="min-h-10 rounded-lg border border-input bg-background px-2"
              />
            </label>
            <label className="flex flex-1 flex-col gap-1">
              <span className="text-muted-foreground">To</span>
              <input
                type="date"
                value={dayToIso(custom.end)}
                min={dayToIso(model.firstDay)}
                max={dayToIso(limit)}
                onChange={(event) => event.target.value && setCustom(customRange(custom.start, isoToDay(event.target.value)))}
                className="min-h-10 rounded-lg border border-input bg-background px-2"
              />
            </label>
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => step(-1)}
            disabled={!canGoBack}
            aria-label="Previous period"
            className="flex size-10 items-center justify-center rounded-full border border-border text-lg disabled:opacity-30"
          >
            ‹
          </button>
          <p className="flex-1 text-center text-sm font-semibold" aria-live="polite">
            {describe(preset, period)}
          </p>
          <button
            type="button"
            onClick={() => step(1)}
            disabled={!canGoForward}
            aria-label="Next period"
            className="flex size-10 items-center justify-center rounded-full border border-border text-lg disabled:opacity-30"
          >
            ›
          </button>
        </div>

        <Segmented
          label="Unit"
          value={metric}
          onChange={setMetric}
          options={[
            { value: "kwh", label: "kWh" },
            { value: "cost", label: "$" },
          ]}
        />
      </div>

      <Card className="flex flex-col gap-3">
        <div>
          <p className="text-sm text-muted-foreground">{subject}</p>
          <p className="tabular text-2xl font-semibold">
            {total === null ? "—" : metric === "kwh" ? `${fmtKwh(total, 0)} kWh` : fmtMoney(total)}
          </p>
          <p className="text-sm">
            <Change value={series.changePct} />
          </p>
          {metric === "cost" && noRateNote(model, period) && (
            <p className="text-sm text-muted-foreground">{noRateNote(model, period)}</p>
          )}
        </div>

        <BarChart
          points={series.points}
          unit={series.unit}
          color={color}
          label={`${subject}, ${describe(preset, period)}: ${total === null ? "no figure" : metric === "kwh" ? `${fmtKwh(total, 0)} kWh` : fmtMoney(total)}`}
        />

        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Key">
          <li className="flex items-center gap-1.5">
            <span className="inline-block size-3 rounded-sm" style={{ background: color }} /> This period
          </li>
          <li className="flex items-center gap-1.5">
            <svg width="18" height="6" aria-hidden="true">
              <line x1="0" y1="3" x2="18" y2="3" stroke="var(--foreground)" strokeWidth="2" strokeDasharray="4 3" />
            </svg>
            Same period last year
          </li>
          <li className="flex items-center gap-1.5">
            <svg width="14" height="14" aria-hidden="true">
              <HatchDefs id={legendHatch} />
              <rect width="14" height="14" rx="2" fill={`url(#${legendHatch})`} />
            </svg>
            No data
          </li>
        </ul>
      </Card>

      <div className="flex flex-col gap-1 text-xs text-muted-foreground">
        {hasGap && estimated > 0 && (
          <p>
            The monitor was offline for part of this period. The total includes {fmtKwh(estimated, 0)} kWh worked out from your bill
            for that time; it is not shown on the chart.
          </p>
        )}
        {hasGap && estimated === 0 && <p>The monitor was offline for part of this period, and no bill covers that time yet.</p>}
        {metric === "cost" && total !== null && series.lastYearTotal === null && (
          <p>Last year's rates aren't on file, so there is no $ comparison.</p>
        )}
        {metric === "cost" && total !== null && noRateNote(model, period) === null && !hasPartlyRatedBill(model, period) && (
          <p>$ uses the rates in force each day. Days inside a bill add up to its amount due, after the discount. Days with no bill yet add the supply charge, and the discount isn't taken off.</p>
        )}
      </div>
    </div>
  );
}
