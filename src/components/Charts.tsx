import { useState } from 'react';
import { formatINR, formatQty } from '../utils/formatters';

export interface BarDatum {
  label: string;
  value: number;
  sublabel?: string;
}

export function SimpleBarChart({
  data,
  valueType = 'currency',
  barColor = '#d97706',
  emptyText = 'No chart data recorded yet.',
}: {
  data: BarDatum[];
  valueType?: 'currency' | 'number' | 'percent';
  barColor?: string;
  emptyText?: string;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const maxVal = Math.max(...data.map((d) => d.value), 0);

  if (data.length === 0 || maxVal <= 0) {
    return (
      <div className="h-52 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
        {emptyText}
      </div>
    );
  }

  const formatVal = (v: number) => {
    if (valueType === 'currency') return formatINR(v);
    if (valueType === 'percent') return `${v.toFixed(1)}%`;
    return formatQty(v);
  };

  return (
    <div className="h-52 flex flex-col justify-end gap-2 pt-4">
      <div className="flex-1 flex items-end gap-2.5 min-h-[140px] border-b border-slate-200 dark:border-slate-800 pb-1">
        {data.map((d, idx) => {
          const pct = Math.max(4, Math.round((d.value / maxVal) * 100));
          const isHovered = hoverIdx === idx;
          return (
            <div
              key={d.label + idx}
              className="flex-1 flex flex-col items-center justify-end h-full relative group"
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
            >
              {isHovered && (
                <div className="absolute -top-8 left-1/2 -translate-x-1/2 z-10 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[11px] font-mono tabular-nums px-2 py-1 rounded shadow whitespace-nowrap pointer-events-none">
                  {d.label}: {formatVal(d.value)}
                </div>
              )}
              <div
                className="w-full max-w-[40px] rounded-t-md transition-opacity duration-150"
                style={{
                  height: `${pct}%`,
                  backgroundColor: barColor,
                  opacity: hoverIdx === null || isHovered ? 0.92 : 0.45,
                }}
              />
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-2.5">
        {data.map((d, idx) => (
          <div key={d.label + idx} className="flex-1 text-center min-w-0">
            <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate" title={d.label}>
              {d.label}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function HorizontalRankChart({
  data,
  valueType = 'currency',
  accentColor = '#0f172a',
  emptyText = 'No chart data recorded yet.',
}: {
  data: BarDatum[];
  valueType?: 'currency' | 'number' | 'percent';
  accentColor?: string;
  emptyText?: string;
}) {
  const maxVal = Math.max(...data.map((d) => Math.abs(d.value)), 0);
  if (data.length === 0 || maxVal <= 0) {
    return (
      <div className="h-52 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
        {emptyText}
      </div>
    );
  }

  const formatVal = (v: number) => {
    if (valueType === 'currency') return formatINR(v);
    if (valueType === 'percent') return `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`;
    return formatQty(v);
  };

  return (
    <div className="space-y-3 py-1">
      {data.map((d, idx) => {
        const pct = Math.max(4, Math.min(100, Math.round((Math.abs(d.value) / maxVal) * 100)));
        return (
          <div key={d.label + idx} className="space-y-1">
            <div className="flex items-center justify-between text-xs gap-2">
              <span className="text-slate-700 dark:text-slate-300 font-medium truncate">{d.label}</span>
              <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 shrink-0">
                {formatVal(d.value)}
              </span>
            </div>
            <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-sm overflow-hidden">
              <div
                className="h-full rounded-sm transition-all duration-200"
                style={{ width: `${pct}%`, backgroundColor: accentColor }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function PriceTrendLineChart({
  points,
}: {
  points: Array<{ date: string; price: number; label: string }>;
}) {
  if (points.length === 0) {
    return (
      <div className="h-48 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
        No historical price entries yet.
      </div>
    );
  }

  const minP = Math.min(...points.map((p) => p.price));
  const maxP = Math.max(...points.map((p) => p.price));
  const range = Math.max(1, maxP - minP);

  const width = 560;
  const height = 160;
  const padX = 24;
  const padY = 18;

  const coords = points.map((p, idx) => {
    const x =
      points.length === 1
        ? width / 2
        : padX + (idx / (points.length - 1)) * (width - padX * 2);
    const y = height - padY - ((p.price - minP) / range) * (height - padY * 2);
    return { ...p, x, y };
  });

  const polyline = coords.map((c) => `${c.x},${c.y}`).join(' ');

  return (
    <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-44 min-w-[360px]">
        <line x1={padX} y1={height - padY} x2={width - padX} y2={height - padY} stroke="currentColor" className="text-slate-200 dark:text-slate-800" strokeWidth="1" />
        <line x1={padX} y1={padY} x2={width - padX} y2={padY} stroke="currentColor" strokeDasharray="3 3" className="text-slate-200 dark:text-slate-800" strokeWidth="1" />
        {coords.length > 1 && (
          <polyline
            fill="none"
            stroke="#d97706"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={polyline}
          />
        )}
        {coords.map((c, idx) => (
          <g key={idx}>
            <circle cx={c.x} cy={c.y} r="4" fill="#d97706" />
            <text
              x={c.x}
              y={c.y - 8}
              textAnchor="middle"
              className="fill-slate-700 dark:fill-slate-300 text-[10px] font-mono"
            >
              ₹{Math.round(c.price)}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}
