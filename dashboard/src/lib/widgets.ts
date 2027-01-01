import { fmtPct } from '../../lib/format.ts';

// Small HTML fragments shared by the dashboard. Colors come from CSS variables or arguments, so they follow the theme.

/** Success-rate ring as a conic gradient. `hole` and `track` are CSS colors. */
export function ring(pct: number | null, color: string, hole: string, track: string, size = 56) {
  const inner = size - 10;
  return `<div class="grid shrink-0 place-items-center rounded-full" style="width:${size}px;height:${size}px;background:conic-gradient(${color} ${(pct ?? 0) * 360}deg, ${track} 0)"><div class="grid place-items-center rounded-full text-xs font-semibold" style="width:${inner}px;height:${inner}px;background:${hole}">${fmtPct(pct)}</div></div>`;
}
