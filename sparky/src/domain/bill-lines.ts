import { formatDay } from "./time.ts";
import type { Bill } from "./types.ts";

/** How far a bill's kWh lines may differ from its total, for the rounding on the paper bill. */
export const LINE_TOLERANCE_KWH = 0.01;

/**
 * Whether a sum of kWh lines matches a total within LINE_TOLERANCE_KWH. Compared in thousandths, because float
 * error puts an exact 0.01 difference just over the tolerance (1 - 0.99 is 0.010000000000000009).
 */
export const linesAgree = (sum: number, total: number): boolean =>
  Math.round(Math.abs(sum - total) * 1000) <= Math.round(LINE_TOLERANCE_KWH * 1000);

/**
 * Null when a bill's kWh lines add up to its total (or it has no lines). Otherwise a sentence
 * that names the bill, for the dataset check to print.
 */
export const billLinesProblem = (bill: Bill): string | null => {
  if (bill.kwh === null || !bill.lines || bill.lines.length === 0) return null;
  const sum = bill.lines.reduce((total, line) => total + line.kwh, 0);
  if (linesAgree(sum, bill.kwh)) return null;
  return `The bill for ${formatDay(bill.start)} – ${formatDay(bill.end)}: its kWh lines add up to ${sum.toFixed(2)} kWh, but its total is ${bill.kwh.toFixed(2)} kWh.`;
};

/**
 * The bills to show: a bill whose kWh lines do not add up keeps its total but loses its lines,
 * and the notice says which bills lost them.
 */
export const withCheckedLines = (bills: Bill[]): { bills: Bill[]; notice: string | null } => {
  const problems: string[] = [];
  const checked = bills.map((bill) => {
    const problem = billLinesProblem(bill);
    if (problem === null) return bill;
    problems.push(problem);
    return { ...bill, lines: undefined, linesRejected: true };
  });
  if (problems.length === 0) return { bills: checked, notice: null };
  return {
    bills: checked,
    notice: `${problems.length === 1 ? "A bill's" : "Some bills'"} kWh lines do not add up to its total, so its lines are not shown: ${problems.join(" ")}`,
  };
};
