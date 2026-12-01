import type { SwingPoint } from './price-action.js';

/** Cluster in ascending price order; equal touch counts retain price order. */
export function swingClusters(points: SwingPoint[], tolerance: number) {
  const sorted = [...points].sort((a, b) => a.price - b.price);
  const levels: { price: number; members: SwingPoint[] }[] = [];
  for (const point of sorted) {
    const last = levels.at(-1);
    if (last && Math.abs(point.price - last.price) <= tolerance * Math.abs(last.price)) {
      last.price = (last.price * last.members.length + point.price) / (last.members.length + 1);
      last.members.push(point);
    } else levels.push({ price: point.price, members: [point] });
  }
  return levels.sort((a, b) => b.members.length - a.members.length);
}
