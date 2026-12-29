import { useEffect, useId, useRef, useState } from "react";
import type { SeriesPoint } from "../../domain/metrics.ts";

/** Width of an element, tracked so SVG text stays at its real pixel size on a 320 px phone. */
export const useWidth = (initial = 320) => {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(initial);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setWidth(Math.max(200, Math.floor(element.clientWidth))));
    observer.observe(element);
    setWidth(Math.max(200, Math.floor(element.clientWidth)));
    return () => observer.disconnect();
  }, []);
  return { ref, width };
};

/** A diagonal-line fill for stretches where the monitor was out. */
export function HatchDefs({ id }: { id: string }) {
  return (
    <defs>
      <pattern id={id} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="7" height="7" fill="var(--muted)" />
        <line x1="0" y1="0" x2="0" y2="7" stroke="var(--muted-foreground)" strokeWidth="1.4" opacity="0.6" />
      </pattern>
    </defs>
  );
}

const niceMax = (value: number): number => {
  if (value <= 0) return 1;
  const exponent = Math.pow(10, Math.floor(Math.log10(value)));
  const fraction = value / exponent;
  const step = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10;
  return step * exponent;
};

interface BarChartProps {
  points: SeriesPoint[];
  unit: "kWh" | "$";
  color: string;
  height?: number;
  label: string;
}

const compact = (value: number, unit: "kWh" | "$"): string => {
  const text = value >= 100 ? Math.round(value).toLocaleString("en-AU") : String(Math.round(value * 10) / 10);
  return unit === "$" ? `$${text}` : text;
};

/**
 * Bars for this period, a dashed line or ticks for the same period last year, and a
 * hatched band wherever the monitor had no data. A gap is never drawn as a zero bar.
 */
export function BarChart({ points, unit, color, height = 200, label }: BarChartProps) {
  const { ref, width } = useWidth();
  const hatchId = useId().replace(/:/g, "");
  const left = 38;
  const right = 6;
  const top = 8;
  const bottom = 22;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const peak = niceMax(
    Math.max(0, ...points.map((point) => point.value ?? 0), ...points.map((point) => point.lastYear ?? 0)),
  );
  const slot = plotWidth / Math.max(points.length, 1);
  const barWidth = Math.max(1, slot - (slot > 6 ? 2 : slot > 3 ? 1 : 0));
  const y = (value: number) => top + plotHeight - (value / peak) * plotHeight;
  const xCenter = (index: number) => left + slot * index + slot / 2;

  const ghost = points
    .map((point, index) => (point.lastYear === null ? null : `${xCenter(index)},${y(point.lastYear)}`))
    .filter((entry): entry is string => entry !== null);
  const everyN = Math.max(1, Math.ceil(points.length / 5));
  const gapRuns: Array<{ from: number; to: number }> = [];
  points.forEach((point, index) => {
    if (point.kind !== "gap") return;
    const last = gapRuns[gapRuns.length - 1];
    if (last && last.to === index - 1) last.to = index;
    else gapRuns.push({ from: index, to: index });
  });

  return (
    <div ref={ref} className="w-full">
      <svg width={width} height={height} role="img" aria-label={label} className="block">
        <HatchDefs id={hatchId} />
        {[0, 0.5, 1].map((fraction) => (
          <g key={fraction}>
            <line
              x1={left}
              x2={width - right}
              y1={y(peak * fraction)}
              y2={y(peak * fraction)}
              stroke="var(--border)"
              strokeWidth="1"
            />
            <text x={left - 6} y={y(peak * fraction) + 4} textAnchor="end" fontSize="11" fill="var(--muted-foreground)">
              {compact(peak * fraction, unit)}
            </text>
          </g>
        ))}
        {gapRuns.map((run) => (
          <g key={run.from}>
            <rect
              x={left + slot * run.from}
              y={top}
              width={slot * (run.to - run.from + 1)}
              height={plotHeight}
              fill={`url(#${hatchId})`}
            />
            {slot * (run.to - run.from + 1) > 56 && (
              <text
                x={left + slot * run.from + (slot * (run.to - run.from + 1)) / 2}
                y={top + plotHeight / 2}
                textAnchor="middle"
                fontSize="11"
                fontWeight="600"
                fill="var(--foreground)"
                stroke="var(--background)"
                strokeWidth="3"
                paintOrder="stroke"
              >
                No data
              </text>
            )}
          </g>
        ))}
        {points.map((point, index) =>
          point.value === null ? null : (
            <rect
              key={index}
              x={xCenter(index) - barWidth / 2}
              y={y(point.value)}
              width={barWidth}
              height={Math.max(0, top + plotHeight - y(point.value))}
              fill={color}
              rx={barWidth > 5 ? 2 : 0}
            />
          ),
        )}
        {points.length >= 8 && ghost.length > 1 && (
          <polyline
            points={ghost.join(" ")}
            fill="none"
            stroke="var(--foreground)"
            strokeWidth="1.5"
            strokeDasharray="4 3"
            opacity="0.75"
          />
        )}
        {points.length < 8 &&
          points.map((point, index) =>
            point.lastYear === null ? null : (
              <line
                key={index}
                x1={xCenter(index) - slot * 0.4}
                x2={xCenter(index) + slot * 0.4}
                y1={y(point.lastYear)}
                y2={y(point.lastYear)}
                stroke="var(--foreground)"
                strokeWidth="2"
                strokeDasharray="4 3"
                opacity="0.75"
              />
            ),
          )}
        {points.map((point, index) =>
          index % everyN === 0 ? (
            <text key={index} x={xCenter(index)} y={height - 6} textAnchor="middle" fontSize="11" fill="var(--muted-foreground)">
              {point.label.replace(/^\w{3} /, "")}
            </text>
          ) : null,
        )}
      </svg>
    </div>
  );
}

interface SparklineProps {
  values: Array<number | null>;
  color: string;
  width?: number;
  height?: number;
}

/** Thirty days of daily usage. Days with no data break the line instead of dropping to zero. */
export function Sparkline({ values, color, width = 120, height = 32 }: SparklineProps) {
  const peak = Math.max(...values.map((value) => value ?? 0), 0.001);
  const step = width / (values.length - 1);
  const segments: string[][] = [[]];
  values.forEach((value, index) => {
    if (value === null) {
      if (segments[segments.length - 1]!.length > 0) segments.push([]);
      return;
    }
    segments[segments.length - 1]!.push(`${(index * step).toFixed(1)},${(height - 2 - (value / peak) * (height - 4)).toFixed(1)}`);
  });
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Daily usage, last 30 days" className="block">
      {segments
        .filter((segment) => segment.length > 1)
        .map((segment, index) => (
          <polyline key={index} points={segment.join(" ")} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        ))}
    </svg>
  );
}
