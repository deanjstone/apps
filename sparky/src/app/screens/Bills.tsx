import { useState } from "react";
import { billRows, billSplit, unratedSpan, type BillRow, type BillSplitRow } from "../../domain/metrics.ts";
import { formatDay } from "../../domain/time.ts";
import type { Model } from "../../domain/model.ts";
import type { Bill, BillLine } from "../../domain/types.ts";
import { BackLink, Card, Change } from "../components/ui.tsx";
import { useApp } from "../data.tsx";
import { fmtKwh, fmtMoney, fmtShare } from "../format.ts";
import { REMOVE_FAILED, removeOutcome } from "../load-error.ts";
import { href } from "../router.ts";
import { channelColor, channelLabel, labelsFor } from "../settings.ts";
import { sortCircuitsByLabel } from "../circuit-order.ts";
import { CIRCUITS } from "../../domain/types.ts";

/** A split's rows in the order of the names shown, A to Z. */
const byName = <T extends { id: (typeof CIRCUITS)[number] }>(rows: T[], labels: ReturnType<typeof labelsFor>): T[] =>
  sortCircuitsByLabel(CIRCUITS, labels).map((id) => rows.find((row) => row.id === id)!);

const period = (row: BillRow): string =>
  `${formatDay(row.bill.start, false)} – ${formatDay(row.bill.end)}`;

const NOT_ENTERED = "Not entered";

const matchText = (row: BillRow): string => (row.match === null ? "—" : `${Math.round(row.match)}%`);

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="tabular text-sm font-semibold">{value}</dd>
    </div>
  );
}

const SPLIT_NOTE = "Split by usage cost. Includes the supply charge and your discount.";
const KWH_NOTE = "Split by kWh. This bill has no rates on file.";

/** The kWh note: the whole bill unrated, or only the days named that have no rate on file. */
const kwhNote = (model: Model, bill: Bill): string => {
  const span = unratedSpan(model, bill);
  if (span === null || (span.start === bill.start && span.end === bill.end)) return KWH_NOTE;
  return `No rate on file for ${formatDay(span.start)} – ${formatDay(span.end)}, so the whole bill is split by kWh.`;
};

/** The bill's split, or null where the monitor covered too little. */
const useSplit = (bill: Bill): { rows: BillSplitRow[]; basis: "cost" | "kwh" } | null => {
  const { model } = useApp();
  return billSplit(model, bill);
};

/** A circuit's dollars and percentage of a bill, written the same way on the list card and the bill page. */
const figures = (row: BillSplitRow): [string, string] => [fmtMoney(row.cents / 100), fmtShare(row.percent)];

function WhereTheMoneyWent({ bill }: { bill: Bill }) {
  const { settings, model } = useApp();
  const split = useSplit(bill);
  return (
    <section aria-labelledby="money-heading" className="flex flex-col gap-2">
      <h3 id="money-heading" className="text-base font-semibold">
        Where the money went
      </h3>
      {split === null ? (
        <p className="text-sm text-muted-foreground">The monitor covered too little</p>
      ) : (
        <>
          <ul className="flex flex-col gap-1.5">
            {byName(split.rows, labelsFor(settings)).map((row) => (
              <li key={row.id} className="flex flex-col gap-1 py-1">
                <span className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="font-medium">{channelLabel(settings, row.id)}</span>
                  <span className="tabular text-muted-foreground">
                    {figures(row).join(" · ")}
                  </span>
                </span>
                <span className="block h-3 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
                  <span
                    className="block h-full rounded-full"
                    style={{ width: `${(row.cents / Math.max(...split.rows.map((other) => other.cents))) * 100}%`, background: channelColor(row.id) }}
                  />
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">{split.basis === "cost" ? SPLIT_NOTE : kwhNote(model, bill)}</p>
        </>
      )}
    </section>
  );
}

const LINE_KIND_LABEL: Record<BillLine["kind"], string> = {
  general: "General",
  peak: "Peak",
  "off-peak": "Off-peak",
};

const lineLabel = (line: BillLine): string =>
  line.start === undefined || line.end === undefined
    ? LINE_KIND_LABEL[line.kind]
    : `${LINE_KIND_LABEL[line.kind]}, ${formatDay(line.start, false)} – ${formatDay(line.end)}`;

/** The kWh lines as printed on the bill, then the total they add up to. */
function BilledUsage({ bill }: { bill: Bill }) {
  return (
    <section aria-labelledby="billed-heading" className="flex flex-col gap-2">
      <h3 id="billed-heading" className="text-base font-semibold">
        Billed usage
      </h3>
      <Card>
        <dl className="flex flex-col divide-y divide-border">
          {(bill.lines ?? []).map((line) => (
            <div key={lineLabel(line)} className="flex items-baseline justify-between gap-4 py-2 first:pt-0">
              <dt className="text-sm text-muted-foreground">{lineLabel(line)}</dt>
              <dd className="tabular text-right text-sm font-medium">{fmtKwh(line.kwh, 2)} kWh</dd>
            </div>
          ))}
          <div className="flex items-baseline justify-between gap-4 py-2 first:pt-0 last:pb-0">
            <dt className="text-sm font-semibold">Total</dt>
            <dd className="tabular text-right text-sm font-semibold">{bill.kwh === null ? NOT_ENTERED : `${fmtKwh(bill.kwh, 2)} kWh`}</dd>
          </div>
        </dl>
      </Card>
    </section>
  );
}

const UPLOADED_BILL_ID = /^upload-[0-9a-f]{16}$/;

type RemoveState = { status: "idle" } | { status: "removing" } | { status: "failed"; message: string };

/**
 * Removes a bill the owner uploaded, with its file, so a corrected one can be sent. A bill from the stored
 * dataset has no upload to remove, so it gets no button.
 */
function RemoveUploadedBill({ bill }: { bill: Bill }) {
  const [state, setState] = useState<RemoveState>({ status: "idle" });
  if (!UPLOADED_BILL_ID.test(bill.id)) return null;

  const remove = async () => {
    if (!confirm("Remove this bill and its file? You can send a corrected bill afterwards.")) return;
    setState({ status: "removing" });
    try {
      const response = await fetch(`/api/bills/${encodeURIComponent(bill.id)}`, {
        method: "DELETE",
        signal: AbortSignal.timeout(12_000),
      });
      const outcome = removeOutcome(response.status, await response.json().catch(() => null));
      if (!outcome.reload) {
        setState({ status: "failed", message: outcome.message });
        return;
      }
      // A full reload: the bill is gone from the stored data, so the list shows without it.
      location.reload();
    } catch (error) {
      console.warn("The bill could not be removed", error);
      setState({ status: "failed", message: REMOVE_FAILED });
    }
  };

  return (
    <section aria-labelledby="remove-heading" className="flex flex-col gap-2">
      <h3 id="remove-heading" className="text-base font-semibold">
        Uploaded bill
      </h3>
      <button
        type="button"
        onClick={remove}
        disabled={state.status === "removing"}
        className="min-h-11 rounded-md border border-destructive px-4 text-sm font-medium text-destructive disabled:opacity-60"
      >
        {state.status === "removing" ? "Removing…" : "Remove this bill"}
      </button>
      {state.status === "failed" && (
        <p role="alert" className="text-sm text-destructive">
          {state.message}
        </p>
      )}
    </section>
  );
}

function Detail({ row }: { row: BillRow }) {
  const { bill } = row;
  const rows: Array<[string, string]> = [
    ["Amount due", fmtMoney(bill.amountDue)],
    [
      "Credits",
      bill.credits === null
        ? "Not on file"
        : `${fmtMoney(bill.credits)}${bill.creditsSource === "derived" ? " (worked out)" : ""}`,
    ],
    ["Days", String(row.days)],
    ["Usage a day", row.kwhPerDay === null ? NOT_ENTERED : `${fmtKwh(row.kwhPerDay, 2)} kWh`],
    ["Cost a day", fmtMoney(row.costPerDay)],
    ["Same time last year", bill.kwhPerDayLastYear === null ? "—" : `${fmtKwh(bill.kwhPerDayLastYear, 2)} kWh a day`],
    ...(bill.kwh === null
      ? []
      : [["Bill match", row.match === null ? "The monitor covered too little" : `${Math.round(row.match)}%`] as [string, string]]),
    ["Monitor measured", `${fmtKwh(row.meteredKwh, 0)} kWh`],
  ];
  if (row.estimateKwh > 0) rows.push(["Worked out from the bill for offline time", `${fmtKwh(row.estimateKwh, 0)} kWh over ${row.gapDays} days`]);
  rows.push(["Source", bill.source]);

  return (
    <div className="flex flex-col gap-3">
      <BackLink href={href("bills")}>All bills</BackLink>
      <div>
        <h2 className="text-xl font-semibold">{period(row)}</h2>
        <p className="text-sm">
          <Change value={row.changePct} />
        </p>
      </div>
      <Card>
        <dl className="flex flex-col divide-y divide-border">
          {rows.map(([label, value]) => (
            <div key={label} className="flex items-baseline justify-between gap-4 py-2 first:pt-0 last:pb-0">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="tabular text-right text-sm font-medium">{value}</dd>
            </div>
          ))}
        </dl>
      </Card>
      {((bill.lines !== undefined && bill.lines.length > 0) || bill.linesRejected === true) && <BilledUsage bill={bill} />}
      <WhereTheMoneyWent bill={bill} />
      <RemoveUploadedBill bill={bill} />
      <p className="text-xs text-muted-foreground">
        {bill.kwh !== null && "Bill match is how closely the monitor's usage agrees with the bill, on the days the monitor was working."}
        {bill.creditsSource === "derived" && " Credits for this bill were worked out as the charges at the current rates less the amount due."}
      </p>
    </div>
  );
}

/** One stacked bar in the circuit colours, with the dollars and percentages as text so colour is not the only cue. */
function CompactSplit({ bill }: { bill: Bill }) {
  const { settings } = useApp();
  const split = useSplit(bill);
  if (split === null) return <p className="text-xs text-muted-foreground">The monitor covered too little</p>;
  return (
    <div className="flex flex-col gap-1.5">
      <span className="flex h-3 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
        {byName(split.rows, labelsFor(settings)).map((row) => (
          <span key={row.id} className="block h-full" style={{ width: `${row.share * 100}%`, background: channelColor(row.id) }} />
        ))}
      </span>
      <dl className="tabular grid grid-cols-3 gap-x-2 text-xs text-muted-foreground">
        {byName(split.rows, labelsFor(settings)).map((row) => (
          <div key={row.id} className="flex min-w-0 flex-col whitespace-nowrap">
            <dt>{channelLabel(settings, row.id)}</dt>
            <dd className="font-medium text-foreground">{figures(row)[0]}</dd>
            <dd>{figures(row)[1]}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function Bills({ billId }: { billId: string | null }) {
  const { model } = useApp();
  const rows = billRows(model).reverse();
  const open = billId ? rows.find((row) => row.bill.id === billId) : undefined;
  if (open) return <Detail row={open} />;

  return (
    <ul className="flex flex-col gap-3">
      {rows.map((row) => (
        <li key={row.bill.id}>
          <a href={href("bills", row.bill.id)} aria-label={`Bill for ${period(row)}: open details`}>
            <Card className="flex flex-col gap-3 active:bg-muted">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-sm font-semibold">{period(row)}</p>
                <p className="tabular text-xl font-semibold">{fmtMoney(row.amountDue)}</p>
              </div>
              <dl className={row.bill.kwh === null ? "grid grid-cols-3 gap-2" : "grid grid-cols-4 gap-2"}>
                <Figure label="kWh a day" value={row.kwhPerDay === null ? NOT_ENTERED : fmtKwh(row.kwhPerDay)} />
                <Figure label="$ a day" value={fmtMoney(row.costPerDay)} />
                <Figure label="vs last year" value={row.changePct === null ? "—" : `${row.changePct > 0 ? "▲" : "▼"} ${Math.abs(Math.round(row.changePct))}%`} />
                {row.bill.kwh !== null && <Figure label="Bill match" value={matchText(row)} />}
              </dl>
              <CompactSplit bill={row.bill} />
            </Card>
          </a>
        </li>
      ))}
    </ul>
  );
}
