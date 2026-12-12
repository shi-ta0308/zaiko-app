import { daysBetween, sortedPurchases } from './logic.js';

const NS = 'http://www.w3.org/2000/svg';

function el(name, attrs, text) {
  const node = document.createElementNS(NS, name);
  Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
  if (text !== undefined) node.textContent = text;
  return node;
}

// 購入日を横軸、単価を縦軸にした折れ線グラフ
export function priceChart(item) {
  const list = sortedPurchases(item);
  const W = 320, H = 160, L = 48, R = 12, T = 12, B = 24;
  const prices = list.map((p) => p.price);
  let min = Math.min(...prices), max = Math.max(...prices);
  if (min === max) { min = Math.max(min - 10, 0); max += 10; }
  const span = daysBetween(list[0].date, list.at(-1).date);
  const x = (p) => (span ? L + (daysBetween(list[0].date, p.date) / span) * (W - L - R) : (L + W - R) / 2);
  const y = (v) => T + ((max - v) / (max - min)) * (H - T - B);

  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': '価格の推移グラフ' });
  [max, (max + min) / 2, min].forEach((v) => {
    svg.append(el('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'grid' }));
    svg.append(el('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' }, `¥${Math.round(v).toLocaleString()}`));
  });
  svg.append(el('polyline', { points: list.map((p) => `${x(p)},${y(p.price)}`).join(' '), class: 'line' }));
  list.forEach((p) => {
    const dot = el('circle', { cx: x(p), cy: y(p.price), r: 4, class: 'dot' });
    dot.append(el('title', {}, `${p.date} ¥${p.price.toLocaleString()} ${p.shop}`));
    svg.append(dot);
  });
  svg.append(el('text', { x: L, y: H - 6 }, list[0].date));
  if (span) svg.append(el('text', { x: W - R, y: H - 6, 'text-anchor': 'end' }, list.at(-1).date));
  return svg;
}
