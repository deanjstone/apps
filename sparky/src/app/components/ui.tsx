import type { ReactNode } from "react";
import { fmtPct } from "../format.ts";

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-border bg-card p-4 text-card-foreground ${className}`}>{children}</div>;
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (next: T) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex rounded-lg bg-muted p-1">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={`min-h-9 flex-1 rounded-md px-2 text-sm font-medium ${
            option.value === value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** "+21% on last year", with the arrow and word as well as the sign, not colour alone. */
export function Change({ value, suffix = "vs last year" }: { value: number | null; suffix?: string }) {
  if (value === null) return <span className="text-muted-foreground">No figure for last year</span>;
  const arrow = Math.round(value) === 0 ? "•" : value > 0 ? "▲" : "▼";
  return (
    <span className="tabular text-muted-foreground">
      <span aria-hidden="true">{arrow} </span>
      {fmtPct(value)} {suffix}
    </span>
  );
}

export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} className="inline-flex min-h-9 items-center gap-1 text-sm font-medium text-primary-text">
      <span aria-hidden="true">‹</span> {children}
    </a>
  );
}
