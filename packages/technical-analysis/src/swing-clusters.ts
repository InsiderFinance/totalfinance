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

/**
 * Cluster swings in confirmation (index) order. Each swing joins the existing cluster whose running
 * centroid is nearest and within the relative tolerance, else it starts a new cluster. Later swings
 * never move earlier members, so a cluster with members up to bar t is reproducible from bars up to
 * t. Clusters are returned in creation order.
 */
export function causalSwingClusters(points: readonly SwingPoint[], tolerance: number) {
  const ordered = [...points].sort((a, b) => a.index - b.index);
  const levels: { price: number; members: SwingPoint[] }[] = [];
  for (const point of ordered) {
    let nearest: (typeof levels)[number] | undefined;
    for (const level of levels) {
      const distance = Math.abs(point.price - level.price);
      if (
        distance <= tolerance * Math.abs(level.price) &&
        (nearest === undefined || distance < Math.abs(point.price - nearest.price))
      )
        nearest = level;
    }
    if (nearest === undefined) levels.push({ price: point.price, members: [point] });
    else {
      nearest.price = nearest.price + (point.price - nearest.price) / (nearest.members.length + 1);
      nearest.members.push(point);
    }
  }
  return levels;
}
