import { fmtPct } from '../../lib/format.ts';

// Small HTML fragments shared by the dashboard. Colors come from CSS variables or arguments, so they follow the theme.

export interface RingSegment {
  /** Share of the full circle, 0 to 1 */
  share: number;
  color: string;
}

/**
 * A ring made of colored segments on a track, with a label in the middle.
 * `hole` and `track` are CSS colors.
 */
export function ring(segments: RingSegment[], label: number | null, hole: string, track: string, size = 56) {
  const inner = size - 10;
  let at = 0;
  const stops = segments
    .filter((s) => s.share > 0)
    .map((s) => {
      const from = at;
      at += s.share * 360;
      return `${s.color} ${from}deg ${at}deg`;
    });
  stops.push(`${track} ${at}deg 360deg`);
  return `<div class="grid shrink-0 place-items-center rounded-full" style="width:${size}px;height:${size}px;background:conic-gradient(${stops.join(', ')})"><div class="grid place-items-center rounded-full text-xs font-semibold" style="width:${inner}px;height:${inner}px;background:${hole}">${fmtPct(label)}</div></div>`;
}
