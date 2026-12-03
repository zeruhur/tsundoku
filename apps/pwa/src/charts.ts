import { h, svg } from './dom';

export interface Bar {
  label: string;
  value: number;
  /** Shown on hover and to screen readers; defaults to "label: value". */
  title?: string;
}

/**
 * A vertical bar chart as inline SVG, sized by its container. Labels are
 * thinned out when there are many bars. The table version is in the
 * figure's caption for screen readers.
 */
export function barChart(bars: Bar[], opts: { caption: string; unit?: string; height?: number }): HTMLElement {
  const height = opts.height ?? 160;
  const width = Math.max(240, bars.length * 28);
  const max = Math.max(1, ...bars.map((b) => b.value));
  const top = 16;
  const bottom = 28;
  const plot = height - top - bottom;
  const step = width / Math.max(1, bars.length);
  const barW = Math.max(4, Math.min(36, step * 0.7));
  const every = Math.ceil(bars.length / 12);
  const g = svg('svg', { viewBox: `0 0 ${width} ${height}`, class: 'chart', role: 'img', 'aria-label': opts.caption, preserveAspectRatio: 'none' });
  g.appendChild(svg('line', { x1: 0, x2: width, y1: top + plot, y2: top + plot, class: 'axis' }));
  bars.forEach((b, i) => {
    const bh = (b.value / max) * plot;
    const x = i * step + (step - barW) / 2;
    const rect = svg('rect', { x, y: top + plot - bh, width: barW, height: Math.max(0, bh), rx: 2, class: 'bar' });
    rect.appendChild(svg('title', {}, b.title ?? `${b.label}: ${b.value}${opts.unit ? ` ${opts.unit}` : ''}`));
    g.appendChild(rect);
    if (b.value > 0 && bars.length <= 16) g.appendChild(svg('text', { x: x + barW / 2, y: top + plot - bh - 4, class: 'bar-value', 'text-anchor': 'middle' }, String(b.value)));
    if (i % every === 0) g.appendChild(svg('text', { x: x + barW / 2, y: height - 8, class: 'bar-label', 'text-anchor': 'middle' }, b.label));
  });
  return h('figure', { class: 'chart-figure' }, g, h('figcaption', null, opts.caption));
}

/** A horizontal progress bar. */
export function progressBar(done: number, total: number, label: string): HTMLElement {
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);
  return h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': total, 'aria-valuenow': done, 'aria-label': label }, h('div', { class: 'progress-fill', style: `width: ${pct}%` }));
}
