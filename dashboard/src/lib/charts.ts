import * as echarts from 'echarts/core';
import { BarChart, LineChart } from 'echarts/charts';
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { EChartsCoreOption } from 'echarts/core';
import type { Outcome } from '../../lib/types.ts';

echarts.use([BarChart, LineChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer]);

export const OUTCOME_LABEL: Record<Outcome, string> = {
  repaired: 'Repaired',
  failed: 'Failed',
  escalated: 'Escalated',
  noop: 'No-op',
  pending: 'Fix pushed, CI open',
  running: 'Running',
  unknown: 'Unknown',
};

export interface Theme {
  text: string;
  muted: string;
  grid: string;
  tooltipBg: string;
  tooltipText: string;
}

export const DARK: Theme = { text: '#cbd5e1', muted: '#64748b', grid: 'rgba(148,163,184,0.14)', tooltipBg: '#0f172a', tooltipText: '#e2e8f0' };
export const LIGHT: Theme = { text: '#334155', muted: '#94a3b8', grid: '#e9edf3', tooltipBg: '#ffffff', tooltipText: '#0f172a' };

export function axisStyle(t: Theme) {
  return {
    axisLine: { lineStyle: { color: t.grid } },
    axisTick: { show: false },
    axisLabel: { color: t.muted, fontSize: 11 },
    splitLine: { lineStyle: { color: t.grid } },
  };
}

export function tooltipStyle(t: Theme) {
  return { backgroundColor: t.tooltipBg, borderColor: t.grid, textStyle: { color: t.tooltipText, fontSize: 12 }, extraCssText: 'box-shadow:0 6px 24px rgba(0,0,0,.25);border-radius:8px' };
}

/** A chart that resizes with its container and can be re-rendered with new options. */
export function makeChart(el: HTMLElement) {
  const chart = echarts.init(el, undefined, { renderer: 'canvas' });
  new ResizeObserver(() => chart.resize()).observe(el);
  return (option: EChartsCoreOption) => chart.setOption({ animationDuration: 300, ...option }, true);
}
