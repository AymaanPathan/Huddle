// The village: cottages in a horseshoe around a green, open towards the viewer, with Huddle's
// tree in the middle and a pond where the ring opens. Units are metres, +z points at the camera.

export type Point = readonly [number, number];

export interface Home {
  /** Where the person stands, at their garden gate. */
  at: Point;
  /** Looking at the green. 0 looks towards +z. */
  facing: number;
  /** The cottage itself. */
  house: Point;
  angle: number;
}

export const TREE: Point = [0, -1.2];
export const HUDDLE_SPOT: Point = [0.2, 1.6];
/** Things people walk around. */
const OBSTACLES: { at: Point; radius: number }[] = [{ at: TREE, radius: 3.4 }];

/** How wide the ring is, so cottages never crowd each other. */
export function ringRadius(count: number): number {
  const arc = (4 * Math.PI) / 3; // 240 degrees
  return Math.max(12, (Math.max(count, 5) * 9.5) / arc);
}

export function pond(count: number): { at: Point; radius: number } {
  return { at: [0, ringRadius(count) * 0.72], radius: 3.6 };
}

/** One home per person, evenly over the horseshoe. Nobody lives right behind the tree. */
export function homes(count: number): Home[] {
  const radius = ringRadius(count);
  const spread = Math.min(120, 30 + count * 15) * (Math.PI / 180);
  // The first people get the places nearest the middle, so a small space still feels together.
  const slots = Array.from({ length: count }, (_, i) => (count === 1 ? 0.35 : -spread + (2 * spread * i) / (count - 1)));
  const order = [...slots].sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);
  return order.map((angle) => {
    const toward = (r: number): Point => [Math.sin(angle) * r, -Math.cos(angle) * r];
    return { at: toward(radius - 0.6), facing: -angle, house: toward(radius + 4.2), angle };
  });
}

/** Everything stands on flat ground inside the village. */
export const groundAt = (): number => 0;

const distanceToSegment = (p: Point, a: Point, b: Point): { distance: number; t: number } => {
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const length = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / length));
  return { distance: Math.hypot(a[0] + dx * t - p[0], a[1] + dz * t - p[1]), t };
};

/** Straight across the green, curving around the tree and the pond. */
export function route(from: Point, to: Point, count: number): Point[] {
  const points: Point[] = [from];
  for (const { at, radius } of [...OBSTACLES, pond(count)]) {
    const last = points[points.length - 1] ?? from;
    const { distance, t } = distanceToSegment(at, last, to);
    if (distance >= radius || t <= 0 || t >= 1) continue;
    // Pass on the side the path already leans to.
    const cx = last[0] + (to[0] - last[0]) * t - at[0];
    const cz = last[1] + (to[1] - last[1]) * t - at[1];
    const length = Math.hypot(cx, cz) || 1;
    const side: Point = length > 0.01 ? [cx / length, cz / length] : [1, 0];
    points.push([at[0] + side[0] * (radius + 0.6), at[1] + side[1] * (radius + 0.6)]);
  }
  points.push(to);
  return points;
}
