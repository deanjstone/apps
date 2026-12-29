const group = (value: number, digits: number): string =>
  value.toLocaleString("en-AU", { minimumFractionDigits: digits, maximumFractionDigits: digits });

export const fmtKwh = (value: number, digits = 1): string => group(value, digits);

export const fmtMoney = (value: number, digits = 2): string =>
  `${value < 0 ? "−" : ""}$${group(Math.abs(value), digits)}`;

/** "+21%" / "−3%". Whole percent, because the household reads it at a glance. */
export const fmtPct = (value: number): string => {
  const rounded = Math.round(Math.abs(value));
  if (rounded === 0) return "0%";
  return `${value > 0 ? "+" : "−"}${rounded}%`;
};

export const fmtShare = (value: number): string => `${Math.round(value)}%`;

/** Plain-English change against last year. */
export const changeWords = (value: number | null): string => {
  if (value === null) return "No figure for last year";
  const rounded = Math.round(Math.abs(value));
  if (rounded === 0) return "Same as last year";
  return `${rounded}% ${value > 0 ? "more" : "less"} than last year`;
};
