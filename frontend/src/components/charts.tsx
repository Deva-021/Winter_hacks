"use client";
/**
 * WarmSeatAI chart library — hand-rolled SVG charts, zero dependencies.
 * Donut · StackedBar · LineChart · BarRow · HeatLegend · ProgressRing
 * All deterministic, responsive, and themed to the design system.
 */
import type { ReactNode } from "react";

export const CHART = {
  forest: "#1F3D2B", soft: "#3D6B4C", gold: "#B08D3E", goldSoft: "#C9A96A",
  berry: "#7C2D3E", ember: "#B4532A", sand: "#E7D9BE", grey: "#6E6A5E",
  ivory: "#FBF8F2",
};

// ---------------------------------------------------------------- Donut
export function Donut({
  parts, size = 150, centerLabel, centerValue,
}: {
  parts: { label: string; value: number; color: string }[];
  size?: number; centerLabel?: string; centerValue?: ReactNode;
}) {
  const total = Math.max(0, parts.reduce((a, p) => a + p.value, 0));
  const r = size / 2 - 14;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none"
          stroke="#F1E9DC" strokeWidth="16" />
        {total > 0 && parts.map((p) => {
          const len = (p.value / total) * c;
          const el = (
            <circle key={p.label} cx={size / 2} cy={size / 2} r={r} fill="none"
              stroke={p.color} strokeWidth="16"
              strokeDasharray={`${Math.max(0, len - 1.5)} ${c - len + 1.5}`}
              strokeDashoffset={-offset}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
              strokeLinecap="butt">
              <title>{`${p.label}: ${p.value}`}</title>
            </circle>
          );
          offset += len;
          return el;
        })}
        <text x="50%" y="46%" textAnchor="middle" fontSize={size / 6.5}
          fontFamily="Fraunces, Georgia, serif" fill="#26251F">
          {centerValue ?? total}
        </text>
        <text x="50%" y="60%" textAnchor="middle" fontSize={size / 13}
          fill="#6E6A5E" letterSpacing="1">
          {centerLabel ?? "TOTAL"}
        </text>
      </svg>
    </div>
  );
}

// ---------------------------------------------------------------- Stacked bar
export function StackedBar({
  segments, height = 14, showLabels = true,
}: {
  segments: { label: string; value: number; color: string }[];
  height?: number; showLabels?: boolean;
}) {
  const total = Math.max(1, segments.reduce((a, s) => a + s.value, 0));
  return (
    <div>
      <div className="flex rounded-full overflow-hidden bg-sand"
        style={{ height }}>
        {segments.map((s) => (
          <div key={s.label} title={`${s.label}: ${s.value}`}
            style={{
              width: `${(s.value / total) * 100}%`,
              background: s.color,
              height: "100%",
            }} />
        ))}
      </div>
      {showLabels && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-xs">
          {segments.filter((s) => s.value > 0).map((s) => (
            <span key={s.label} className="flex items-center gap-1.5 text-warmgrey">
              <span className="w-2.5 h-2.5 rounded-full"
                style={{ background: s.color }} />
              {s.label} <b className="text-charcoal">{s.value}</b>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Bar row
export function BarRow({
  label, value, max, hint, color = CHART.gold,
}: {
  label: string; value: number; max: number; hint?: string; color?: string;
}) {
  return (
    <div className="flex items-center gap-3 text-xs">
      <div className="w-24 shrink-0 truncate text-warmgrey">{label}</div>
      <div className="flex-1 h-3.5 bg-sand rounded-full overflow-hidden relative">
        <div className="h-full rounded-full transition-all duration-500"
          style={{
            width: `${Math.min(100, (value / Math.max(1, max)) * 100)}%`,
            background: color,
          }} />
        <span className="absolute inset-0 flex items-center justify-center text-[10px] font-medium text-charcoal/80">
          {hint || value}
        </span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Line chart
export function LineChart({
  points, width = 560, height = 180, color = CHART.forest,
  fill = true, yLabel, dotLabels,
}: {
  points: { x: number; y: number; label?: string }[];
  width?: number; height?: number; color?: string; fill?: boolean;
  yLabel?: string; dotLabels?: boolean;
}) {
  if (points.length < 2)
    return <div className="text-xs text-warmgrey py-10 text-center">
      Not enough data points yet.</div>;
  const pad = { l: 38, r: 12, t: 12, b: 24 };
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const xMin = Math.min(...xs), xMax = Math.max(...xs);
  const yMin = Math.min(...ys) * 0.95, yMax = Math.max(...ys) * 1.05 || 1;
  const X = (x: number) => pad.l + ((x - xMin) / Math.max(1e-9, xMax - xMin)) * (width - pad.l - pad.r);
  const Y = (y: number) => height - pad.b - ((y - yMin) / Math.max(1e-9, yMax - yMin)) * (height - pad.t - pad.b);
  const path = points.map((p, i) => `${i ? "L" : "M"}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join(" ");
  const area = `${path} L${X(xs[xs.length - 1])},${height - pad.b} L${X(xs[0])},${height - pad.b} Z`;
  const yTicks = [yMin, (yMin + yMax) / 2, yMax];
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto">
      {yTicks.map((t, i) => (
        <g key={i}>
          <line x1={pad.l} x2={width - pad.r} y1={Y(t)} y2={Y(t)}
            stroke="#E7D9BE" strokeWidth="1" strokeDasharray="3 4" />
          <text x={pad.l - 6} y={Y(t) + 3} textAnchor="end" fontSize="9"
            fill="#6E6A5E">{Math.round(t)}</text>
        </g>
      ))}
      {fill && <path d={area} fill={color} opacity="0.09" />}
      <path d={path} fill="none" stroke={color} strokeWidth="2.2"
        strokeLinejoin="round" strokeLinecap="round" />
      {points.map((p, i) => (
        <g key={i}>
          <circle cx={X(p.x)} cy={Y(p.y)} r="3.2" fill={color}>
            {p.label && <title>{p.label}</title>}
          </circle>
          {dotLabels && i === points.length - 1 && (
            <text x={X(p.x)} y={Y(p.y) - 8} textAnchor="middle" fontSize="10"
              fontWeight="600" fill={color}>{p.y}</text>
          )}
        </g>
      ))}
      {yLabel && (
        <text x={pad.l} y={10} fontSize="9" fill="#6E6A5E">{yLabel}</text>
      )}
    </svg>
  );
}

// ---------------------------------------------------------------- Progress ring
export function ProgressRing({
  value, max, size = 84, thickness = 7, color = CHART.gold, label,
}: {
  value: number; max: number; size?: number; thickness?: number;
  color?: string; label?: string;
}) {
  const pct = Math.min(1, value / Math.max(1, max));
  const r = size / 2 - thickness / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none"
          stroke="#F1E9DC" strokeWidth={thickness} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none"
          stroke={color} strokeWidth={thickness} strokeLinecap="round"
          strokeDasharray={`${c * pct} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          className="transition-all duration-500" />
        <text x="50%" y="52%" textAnchor="middle" dominantBaseline="middle"
          fontSize={size / 5} fontFamily="Fraunces, Georgia, serif" fill="#26251F">
          {Math.round(pct * 100)}%
        </text>
      </svg>
      {label && (
        <div className="text-[10px] uppercase tracking-wide text-warmgrey text-center mt-1 -mb-1">
          {label}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Heat legend
export function HeatLegend({
  stops,
}: { stops: { color: string; label: string }[] }) {
  return (
    <div className="flex items-center gap-3 text-[10px] text-warmgrey">
      <span className="uppercase tracking-wider">cold</span>
      <div className="flex h-2.5 rounded-full overflow-hidden w-40">
        {stops.map((s) => (
          <div key={s.label} className="flex-1" style={{ background: s.color }}
            title={s.label} />
        ))}
      </div>
      <span className="uppercase tracking-wider">warm</span>
    </div>
  );
}

// ---------------------------------------------------------------- Dot-matrix bar
/** Folia-style RSVP unit bar: one tick per guest, wrapped into rows. */
export function DotMatrixBar({
  ticks, leftLabel, rightLabel,
}: {
  ticks: { color: string; title?: string }[];
  leftLabel: string; rightLabel?: string;
}) {
  const shown = ticks.slice(0, 420);
  return (
    <div>
      <div className="flex items-baseline justify-between mb-2">
        <span className="text-sm font-medium">{leftLabel}</span>
        {rightLabel && <span className="text-xs text-warmgrey">{rightLabel}</span>}
      </div>
      <div className="flex flex-wrap gap-[3px]">
        {shown.map((t, i) => (
          <span key={i} title={t.title}
            className="w-[7px] h-[13px] rounded-[2.5px]"
            style={{ background: t.color }} />
        ))}
      </div>
      {ticks.length > shown.length && (
        <div className="text-[10px] text-warmgrey mt-1">
          +{ticks.length - shown.length} more not shown
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Legend dot
export function LegendDot({
  color, label, dashed,
}: { color: string; label: string; dashed?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-warmgrey">
      {dashed ? (
        <span className="w-4 border-t-2 border-dashed" style={{ borderColor: color }} />
      ) : (
        <span className="w-2.5 h-2.5 rounded-full" style={{ background: color }} />
      )}
      {label}
    </span>
  );
}
