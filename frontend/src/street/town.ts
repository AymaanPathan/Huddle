// The street, built from code. No browser or three.js in here, because the light
// is calculated ahead of time by tools/bake.mjs from exactly the same shapes.
// After changing anything here, run `npm run bake`.
//
// Units are metres. +x is right along the street, +z is towards the park (and
// the camera), +y is up. The houses in the story stand on the far side (-z).

export type V3 = [number, number, number];

interface MaterialInfo {
  /** A photo material in public/world/surfaces, or null for a plain colour. */
  surface: string | null;
  /** Metres one copy of the photo covers. */
  tile: number;
  /** How much light it bounces. */
  albedo: V3;
  rough: number;
  /** Light it gives off. */
  glow?: V3;
}

const define = <K extends string>(materials: Record<K, MaterialInfo>): Record<K, MaterialInfo> => materials;

export const MATERIALS = define({
  road: { surface: 'asphalt_02', tile: 4.5, albedo: [0.12, 0.12, 0.11], rough: 1 },
  pavement: { surface: 'concrete_tiles_02', tile: 1.83, albedo: [0.14, 0.12, 0.11], rough: 1 },
  plaza: { surface: 'concrete_pavers_02', tile: 2.2, albedo: [0.19, 0.14, 0.1], rough: 1 },
  grass: { surface: 'leafy_grass', tile: 2.6, albedo: [0.14, 0.16, 0.06], rough: 1 },
  concrete: { surface: 'grey_plaster_02', tile: 3, albedo: [0.3, 0.27, 0.21], rough: 1 },
  stone: { surface: 'plaster_grey_04', tile: 3, albedo: [0.32, 0.3, 0.25], rough: 1 },
  brick: { surface: 'red_brick', tile: 1.6, albedo: [0.28, 0.14, 0.08], rough: 1 },
  brown: { surface: 'brick_wall_11', tile: 4, albedo: [0.15, 0.1, 0.06], rough: 1 },
  rose: { surface: 'brick_wall_09', tile: 2.01, albedo: [0.36, 0.23, 0.17], rough: 1 },
  cream: { surface: 'painted_worn_brick', tile: 1.8, albedo: [0.41, 0.34, 0.19], rough: 1 },
  siding: { surface: 'exterior_wall_cladding_03', tile: 1.96, albedo: [0.42, 0.39, 0.33], rough: 1 },
  white: { surface: 'white_plaster_02', tile: 3.2, albedo: [0.5, 0.46, 0.38], rough: 1 },
  wash: { surface: 'painted_plaster_wall', tile: 3, albedo: [0.5, 0.45, 0.42], rough: 1 },
  slate: { surface: 'grey_roof_01', tile: 6, albedo: [0.09, 0.09, 0.08], rough: 1 },
  terrazzo: { surface: 'terrazzo_tiles', tile: 2, albedo: [0.28, 0.18, 0.12], rough: 1 },
  granite: { surface: 'granite_tile', tile: 1.6, albedo: [0.09, 0.09, 0.09], rough: 1 },
  paint: { surface: null, tile: 1, albedo: [0.5, 0.5, 0.5], rough: 0.5 },
  metal: { surface: null, tile: 1, albedo: [0.4, 0.4, 0.4], rough: 0.42 },
  cloth: { surface: null, tile: 1, albedo: [0.5, 0.5, 0.5], rough: 0.95 },
  glass: { surface: null, tile: 1, albedo: [0.06, 0.07, 0.08], rough: 0.08 },
  clear: { surface: null, tile: 1, albedo: [0.1, 0.1, 0.1], rough: 0.05 },
  line: { surface: null, tile: 1, albedo: [0.45, 0.43, 0.38], rough: 0.9 },
  signs: { surface: null, tile: 1, albedo: [0.4, 0.4, 0.4], rough: 0.5 },
  boxes: { surface: null, tile: 1, albedo: [0.5, 0.5, 0.5], rough: 0.6 },
  lamp: { surface: null, tile: 1, albedo: [0.9, 0.9, 0.9], rough: 0.5, glow: [9, 8.6, 7.8] },
});

export type Mat = keyof typeof MATERIALS;

/** A patch of the light map. The four corners say which piece of wall it lights. */
export interface Chart {
  x: number;
  y: number;
  w: number;
  h: number;
  corners: [V3, V3, V3, V3];
  normal: V3;
  /** Thin things (railings, wires) get a single value for all sides. */
  dot: boolean;
}

export interface Part {
  mat: Mat;
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  uv1: Float32Array;
  color: Float32Array;
  index: Uint32Array;
}

export interface Town {
  parts: Part[];
  charts: Chart[];
  lightMap: { width: number; height: number };
}

export interface Plant {
  kind: 'ash' | 'oak' | 'bush';
  at: V3;
  size: number;
  turn: number;
}

export function normalise([x, y, z]: V3): V3 {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

/** Direction to the sun: a warm, late afternoon over the park. */
export const SUN: V3 = normalise([-0.55, 0.68, 0.6]);

export const PLANTS: Plant[] = [
  { kind: 'ash', at: [-11.5, 0.1, 10.5], size: 1.1, turn: 0.4 },
  { kind: 'oak', at: [12.8, 0.1, 11], size: 1.15, turn: 2.1 },
  { kind: 'ash', at: [-26, 0.1, 11.5], size: 1.2, turn: 3.9 },
  { kind: 'oak', at: [27, 0.1, 10.2], size: 1.2, turn: 5 },
  { kind: 'ash', at: [40, 0.1, 12], size: 1.1, turn: 1.2 },
  { kind: 'oak', at: [-40, 0.1, 10.5], size: 1.1, turn: 0.2 },
  { kind: 'oak', at: [24.7, 0.15, -8.9], size: 0.78, turn: 1 },
  { kind: 'ash', at: [11.6, 0, -17], size: 1.05, turn: 2.2 },
  { kind: 'bush', at: [15.2, 0.15, -7.4], size: 0.85, turn: 0.5 },
  { kind: 'bush', at: [13.7, 0.15, -7.5], size: 0.7, turn: 2.5 },
  { kind: 'bush', at: [21.4, 0.15, -7.3], size: 0.8, turn: 4 },
  { kind: 'bush', at: [22.9, 0.15, -7.5], size: 0.95, turn: 1.4 },
  { kind: 'bush', at: [-23.1, 0.62, -6.75], size: 0.6, turn: 0.1 },
  { kind: 'bush', at: [-16.2, 0.62, -6.75], size: 0.65, turn: 3.3 },
  { kind: 'bush', at: [-34.6, 0.62, -6.75], size: 0.65, turn: 2.2 },
  { kind: 'bush', at: [-7.4, 0.1, 13.3], size: 0.9, turn: 5 },
  { kind: 'bush', at: [7.3, 0.1, 13.6], size: 1, turn: 2.7 },
  { kind: 'bush', at: [-17.9, 0.1, 8.4], size: 0.9, turn: 1.7 },
  { kind: 'bush', at: [19.4, 0.1, 8.4], size: 1, turn: 0.7 },
];

/** Where people stand. Feet height comes from groundAt. */
export const PLACES = {
  huddle: [0.3, 8.1],
  dadChair: [19.35, -11.3],
  dadStand: [19.2, -10.6],
  dadVisitor: [18.5, -9.75],
  dadStep: [18.5, -8.5],
  dadGate: [18.5, -5.2],
  miaDoor: [-18.2, -6.1],
  marcusDoor: [-29.6, -6.1],
  kenjiDoor: [33.2, -5.6],
  shopFront: [2.2, -5.95],
  pharmacist: [2.2, -8.1],
  meet: [10.4, -5],
} satisfies Record<string, [number, number]>;

/** Height of the ground under someone's feet. */
export function groundAt(x: number, z: number): number {
  const ramp = (from: number, to: number, t: number): number => from + (to - from) * Math.max(0, Math.min(1, t));
  if (x > 0.5 && x < 6 && z < -6.6 && z > -10.7) return 0.18;
  if (x > 15.9 && x < 22.1 && z < -8.85) return x > 17.4 && x < 19.6 ? ramp(0.15, 0.5, (-8.85 - z) / 0.4) : 0.5;
  if (Math.abs(z) < 3.4) return 0;
  return ramp(0, 0.15, (Math.abs(z) - 3.4) / 0.2);
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const length = (a: V3): number => Math.hypot(a[0], a[1], a[2]);

export function randomFrom(seed: number): () => number {
  let a = Math.imul(seed, 2654435761);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface QuadOptions {
  tint?: V3 | undefined;
  /** Picture coordinates instead of metres: u0, v0, u1, v1. */
  uv?: [number, number, number, number];
  normals?: [V3, V3, V3, V3] | undefined;
  /** Light map pixels per metre. */
  density?: number;
  /** Use an existing patch of the light map. */
  chart?: number;
}

interface Hole {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

interface Draft {
  position: number[];
  normal: number[];
  uv: number[];
  color: number[];
  chart: number[];
  corner: number[];
  index: number[];
}

const WHITE: V3 = [1, 1, 1];
/** Turns all light map detail up or down. */
const SHARPNESS = 1.6;

class Builder {
  private readonly parts = new Map<Mat, Draft>();
  private readonly charts: Chart[] = [];
  private frame: (p: V3) => V3 = (p) => p;

  /** Everything built inside is moved to x, z and turned by quarter turns. 0 faces the park. */
  at(x: number, z: number, turn: number, build: () => void): void {
    const outer = this.frame;
    const c = [1, 0, -1, 0][turn & 3] ?? 1;
    const s = [0, 1, 0, -1][turn & 3] ?? 0;
    this.frame = (p) => outer([x + p[0] * c + p[2] * s, p[1], z - p[0] * s + p[2] * c]);
    build();
    this.frame = outer;
  }

  /** Corners counter-clockwise from bottom left, seen from the front. */
  quad(mat: Mat, a: V3, b: V3, c: V3, d: V3, o: QuadOptions = {}): void {
    const corners: [V3, V3, V3, V3] = [this.frame(a), this.frame(b), this.frame(c), this.frame(d)];
    const normal = normalise(cross(sub(corners[1], corners[0]), sub(corners[3], corners[0])));
    let chart = o.chart;
    if (chart === undefined) {
      const density = (o.density ?? 7) * SHARPNESS;
      const side = (m: number): number => Math.max(2, Math.min(420, Math.ceil(m * density) + 1));
      chart = this.charts.length;
      this.charts.push({ x: 0, y: 0, w: side(length(sub(corners[1], corners[0]))), h: side(length(sub(corners[3], corners[0]))), corners, normal, dot: false });
    }
    const part = this.parts.get(mat) ?? { position: [], normal: [], uv: [], color: [], chart: [], corner: [], index: [] };
    this.parts.set(mat, part);
    const base = part.position.length / 3;
    const tile = MATERIALS[mat].tile;
    const origin = this.frame([0, 0, 0]);
    corners.forEach((p, i) => {
      const n = o.normals?.[i];
      part.position.push(...p);
      part.normal.push(...(n ? normalise(sub(this.frame(n), origin)) : normal));
      if (o.uv) part.uv.push(i === 0 || i === 3 ? o.uv[0] : o.uv[2], i < 2 ? o.uv[1] : o.uv[3]);
      else if (Math.abs(normal[1]) > 0.7) part.uv.push(p[0] / tile, -p[2] / tile);
      else if (Math.abs(normal[0]) > 0.7) part.uv.push((-Math.sign(normal[0]) * p[2]) / tile, p[1] / tile);
      else part.uv.push((Math.sign(normal[2]) * p[0]) / tile, p[1] / tile);
      part.color.push(...(o.tint ?? WHITE));
      part.chart.push(chart);
      part.corner.push(i);
    });
    part.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** skip: faces nobody sees. f front, b back, l left, r right, t top, d down. */
  box(mat: Mat, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, skip = '', o: QuadOptions = {}): void {
    if (!skip.includes('f')) this.quad(mat, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], o);
    if (!skip.includes('b')) this.quad(mat, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], o);
    if (!skip.includes('r')) this.quad(mat, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], o);
    if (!skip.includes('l')) this.quad(mat, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], o);
    if (!skip.includes('t')) this.quad(mat, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], o);
    if (!skip.includes('d')) this.quad(mat, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], o);
  }

  /** One light value for a small thing, so thousands of them stay cheap. */
  dot(center: V3): number {
    const p = this.frame(center);
    this.charts.push({ x: 0, y: 0, w: 1, h: 1, corners: [p, p, p, p], normal: [0, 1, 0], dot: true });
    return this.charts.length - 1;
  }

  bar(mat: Mat, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, tint: V3 = WHITE, skip = ''): void {
    this.box(mat, x0, y0, z0, x1, y1, z1, skip, { tint, chart: this.dot([(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2]) });
  }

  /** A round post, pipe or tank. */
  tube(mat: Mat, x: number, z: number, y0: number, y1: number, r0: number, r1 = r0, sides = 12, o: QuadOptions & { cap?: boolean } = {}): void {
    const ring = (i: number): V3 => [Math.sin((i / sides) * Math.PI * 2), 0, Math.cos((i / sides) * Math.PI * 2)];
    const at = (v: V3, r: number, y: number): V3 => [x + v[0] * r, y, z + v[2] * r];
    for (let i = 0; i < sides; i++) {
      const a = ring(i);
      const b = ring(i + 1);
      this.quad(mat, at(a, r0, y0), at(b, r0, y0), at(b, r1, y1), at(a, r1, y1), { density: 4, ...o, normals: [a, b, b, a] });
      if (o.cap !== false && i % 2 === 0) this.quad(mat, [x, y1, z], at(a, r1, y1), at(b, r1, y1), at(ring(i + 2), r1, y1), { density: 3, ...o, normals: undefined });
    }
  }

  /** A wall facing the front, with holes left for doors and windows. */
  wall(mat: Mat, x0: number, x1: number, y0: number, y1: number, holes: Hole[], o: QuadOptions = {}): void {
    const cut = (low: number, high: number, values: number[]): number[] => [...new Set([low, high, ...values.filter((v) => v > low && v < high)])].sort((a, b) => a - b);
    const xs = cut(x0, x1, holes.flatMap((h) => [h.x0, h.x1]));
    const ys = cut(y0, y1, holes.flatMap((h) => [h.y0, h.y1]));
    for (let j = 0; j + 1 < ys.length; j++) {
      const bottom = ys[j] ?? 0;
      const top = ys[j + 1] ?? 0;
      let start: number | null = null;
      for (let i = 0; i < xs.length; i++) {
        const left = xs[i] ?? 0;
        const right = xs[i + 1];
        const isWall = right !== undefined && !holes.some((h) => left >= h.x0 && right <= h.x1 && bottom >= h.y0 && top <= h.y1);
        if (isWall) start ??= left;
        else if (start !== null) {
          this.quad(mat, [start, bottom, 0], [left, bottom, 0], [left, top, 0], [start, top, 0], o);
          start = null;
        }
      }
    }
  }

  finish(): Town {
    const width = 2048;
    const order = [...this.charts].sort((a, b) => b.h - a.h);
    let x = 0;
    let y = 0;
    let row = 0;
    for (const chart of order) {
      // One pixel of margin on every side, so neighbours don't bleed into each other.
      if (x + chart.w + 2 > width) {
        x = 0;
        y += row;
        row = 0;
      }
      chart.x = x + 1;
      chart.y = y + 1;
      x += chart.w + 2;
      row = Math.max(row, chart.h + 2);
    }
    const height = Math.ceil((y + row) / 4) * 4;

    const parts = [...this.parts].map(([mat, p]): Part => {
      const uv1 = new Float32Array(p.chart.length * 2);
      p.chart.forEach((c, i) => {
        const chart = this.charts[c];
        const corner = p.corner[i] ?? 0;
        if (!chart) return;
        uv1[i * 2] = (chart.x + 0.5 + (corner === 1 || corner === 2 ? chart.w - 1 : 0)) / width;
        uv1[i * 2 + 1] = (chart.y + 0.5 + (corner >= 2 ? chart.h - 1 : 0)) / height;
      });
      return {
        mat,
        position: new Float32Array(p.position),
        normal: new Float32Array(p.normal),
        uv: new Float32Array(p.uv),
        uv1,
        color: new Float32Array(p.color),
        index: new Uint32Array(p.index),
      };
    });
    return { parts, charts: this.charts, lightMap: { width, height } };
  }
}

// ── Pieces ───────────────────────────────────────────────────

const WOOD: V3 = [0.22, 0.1, 0.045];
const NAVY: V3 = [0.025, 0.05, 0.1];
const GREEN: V3 = [0.03, 0.1, 0.06];
const RED: V3 = [0.3, 0.025, 0.02];
const BLACK: V3 = [0.03, 0.03, 0.032];
const CREAM: V3 = [0.75, 0.7, 0.6];
const PAINTED: V3 = [0.82, 0.82, 0.8];
const IRON: V3 = [0.04, 0.04, 0.045];

const holeAt = (x: number, y: number, w: number, h: number): Hole => ({ x0: x - w / 2, x1: x + w / 2, y0: y, y1: y + h });

/** The inner sides of a hole in a wall. */
function reveal(b: Builder, mat: Mat, { x0, x1, y0, y1 }: Hole, depth: number, o: QuadOptions, floor = true): void {
  b.quad(mat, [x0, y0, 0], [x0, y0, -depth], [x0, y1, -depth], [x0, y1, 0], o);
  b.quad(mat, [x1, y0, -depth], [x1, y0, 0], [x1, y1, 0], [x1, y1, -depth], o);
  b.quad(mat, [x0, y1, -depth], [x1, y1, -depth], [x1, y1, 0], [x0, y1, 0], o);
  if (floor) b.quad(mat, [x0, y0, 0], [x1, y0, 0], [x1, y0, -depth], [x0, y0, -depth], o);
}

/** The glass picture has this many views side by side: first homes, then shops. */
export const VIEWS = 8;
const HOME_VIEWS = 4;
const viewAt = (i: number): [number, number, number, number] => [(i + 0.01) / VIEWS, 0, (i + 0.99) / VIEWS, 1];

/** A sash window: two panes that slide, a stone sill and lintel. */
function windowIn(b: Builder, wall: Mat, h: Hole, frame: V3, random: () => number, tint: V3 | undefined): void {
  const { x0, x1, y0, y1 } = h;
  const depth = 0.13;
  reveal(b, wall, h, depth, { tint });
  const dim = 0.7 + random() * 0.6;
  b.quad('glass', [x0, y0, -depth], [x1, y0, -depth], [x1, y1, -depth], [x0, y1, -depth], { tint: [dim, dim, dim], density: 3, uv: viewAt(Math.floor(random() * HOME_VIEWS)) });
  const f = 0.06;
  const rail = (a: number, c: number, d: number, e: number, out = 0.05): void => {
    b.box('paint', a, c, -depth, d, e, out - depth, 'b', { tint: frame, density: 3 });
  };
  const half = (y0 + y1) / 2;
  rail(x0, y0, x0 + f, y1);
  rail(x1 - f, y0, x1, y1);
  rail(x0 + f, y0, x1 - f, y0 + f * 1.4);
  rail(x0 + f, y1 - f, x1 - f, y1);
  rail(x0 + f, half - 0.03, x1 - f, half + 0.03, 0.06);
  const panes = x1 - x0 > 1.2 ? 3 : 2;
  for (let i = 1; i < panes; i++) {
    const x = x0 + ((x1 - x0) * i) / panes;
    b.bar('paint', x - 0.014, y0 + f, -depth, x + 0.014, y1 - f, 0.025 - depth, frame, 'btd');
  }
  b.box('stone', x0 - 0.09, y0 - 0.09, 0, x1 + 0.09, y0, 0.08, 'b', { density: 4 });
  b.box('stone', x0 - 0.12, y1, 0, x1 + 0.12, y1 + 0.2, 0.025, 'b', { density: 4 });
}

/** A panelled front door with a window above it. */
function doorIn(b: Builder, wall: Mat, h: Hole, tint: V3, wallTint: V3 | undefined): void {
  const { x0, x1, y0, y1 } = h;
  reveal(b, wall, h, 0.2, { tint: wallTint }, false);
  const top = y1 - 0.34;
  for (const [a, c] of [
    [x0, x0 + 0.07],
    [x1 - 0.07, x1],
  ] as const)
    b.box('paint', a, y0, -0.2, c, y1, -0.1, 'bd', { tint: PAINTED, density: 5 });
  b.box('paint', x0 + 0.07, top, -0.2, x1 - 0.07, top + 0.06, -0.1, 'blr', { tint: PAINTED, density: 5 });
  b.quad('glass', [x0 + 0.07, top + 0.06, -0.17], [x1 - 0.07, top + 0.06, -0.17], [x1 - 0.07, y1, -0.17], [x0 + 0.07, y1, -0.17], { density: 4, uv: [0.4 / VIEWS, 0.1, 0.6 / VIEWS, 0.4] });
  b.box('paint', x0 + 0.07, y0, -0.2, x1 - 0.07, top, -0.15, 'blrd', { tint, density: 8 });
  const inner: V3 = [tint[0] * 0.75, tint[1] * 0.75, tint[2] * 0.75];
  const middle = (x0 + x1) / 2;
  for (const [left, right] of [
    [x0 + 0.17, middle - 0.06],
    [middle + 0.06, x1 - 0.17],
  ] as const) {
    for (const [low, high] of [
      [0.08, 0.4],
      [0.5, 0.93],
    ] as const)
      b.box('paint', left, y0 + (top - y0) * low, -0.15, right, y0 + (top - y0) * high, -0.132, 'b', { tint: inner, density: 4 });
  }
  const brass: V3 = [0.75, 0.55, 0.25];
  b.bar('metal', x1 - 0.15, y0 + 0.95, -0.13, x1 - 0.1, y0 + 1.07, -0.08, brass);
  b.bar('metal', middle - 0.13, y0 + (top - y0) * 0.45 - 0.02, -0.15, middle + 0.13, y0 + (top - y0) * 0.45 + 0.03, -0.138, brass);
  b.box('stone', x0 - 0.12, y1, 0, x1 + 0.12, y1 + 0.2, 0.04, 'b', { density: 4 });
}

/** A painted timber shopfront: display windows with a glass door between them. */
function shopfront(b: Builder, h: Hole, tint: V3, view: number): void {
  const { x0, x1, y0, y1 } = h;
  const depth = 0.3;
  const o = { tint, density: 5 };
  const base = y0 + 0.5;
  const doorWidth = 0.98;
  const doorLeft = x0 + (x1 - x0) * 0.5 - doorWidth / 2;
  const doorRight = doorLeft + doorWidth;
  reveal(b, 'stone', h, depth, { density: 4 }, false);
  b.quad('granite', [x0, y0, 0], [x1, y0, 0], [x1, y0, -depth], [x0, y0, -depth], { density: 5 });
  const post = (a: number, c: number): void => {
    b.box('paint', a, y0, -depth, c, y1, 0.02 - 0.12, 'bd', o);
  };
  post(x0, x0 + 0.1);
  post(x1 - 0.1, x1);
  post(doorLeft - 0.08, doorLeft);
  post(doorRight, doorRight + 0.08);
  b.box('paint', x0 + 0.1, y1 - 0.12, -depth, x1 - 0.1, y1, -0.1, 'b', o);
  const [u0, v0, u1, v1] = viewAt(HOME_VIEWS + view);
  const across = (x: number): number => u0 + ((x - x0) / (x1 - x0)) * (u1 - u0);
  const pane = (a: number, c: number, low: number): void => {
    b.quad('glass', [a, low, -depth + 0.04], [c, low, -depth + 0.04], [c, y1 - 0.12, -depth + 0.04], [a, y1 - 0.12, -depth + 0.04], {
      tint: [2.2, 2.2, 2.2],
      density: 4,
      uv: [across(a), v0 + ((low - y0) / (y1 - y0)) * (v1 - v0), across(c), v1],
    });
  };
  for (const [a, c] of [
    [x0 + 0.1, doorLeft - 0.08],
    [doorRight + 0.08, x1 - 0.1],
  ] as const) {
    b.box('paint', a, y0, -depth, c, base, -0.16, 'blrd', o);
    b.box('paint', a + 0.1, y0 + 0.12, -0.16, c - 0.1, base - 0.1, -0.145, 'b', { tint: [tint[0] * 0.75, tint[1] * 0.75, tint[2] * 0.75], density: 4 });
    b.box('paint', a, base, -depth, c, base + 0.06, -0.1, 'bd', o);
    pane(a, c, base + 0.06);
  }
  pane(doorLeft, doorRight, y0 + 0.25);
  b.box('paint', doorLeft, y0, -depth, doorRight, y0 + 0.27, -0.22, 'bd', o);
  b.box('paint', doorLeft, y0 + 2.05, -depth, doorRight, y0 + 2.12, -0.2, 'b', o);
  for (const [a, c] of [
    [doorLeft, doorLeft + 0.09],
    [doorRight - 0.09, doorRight],
  ] as const)
    b.box('paint', a, y0 + 0.27, -depth, c, y0 + 2.05, -0.22, 'bd', o);
  b.bar('metal', doorRight - 0.16, y0 + 0.9, -0.22, doorRight - 0.13, y0 + 1.35, -0.17, [0.7, 0.68, 0.62]);
}

function railing(b: Builder, x0: number, x1: number, y: number, z: number, height: number, tint: V3): void {
  b.box('paint', x0, y + height - 0.05, z - 0.03, x1, y + height, z + 0.03, '', { tint, density: 4 });
  b.bar('paint', x0, y + 0.08, z - 0.015, x1, y + 0.11, z + 0.015, tint);
  const bars = Math.round((x1 - x0) / 0.13);
  for (let i = 0; i <= bars; i++) {
    const x = x0 + ((x1 - x0) * i) / bars;
    b.bar('paint', x - 0.009, y, z - 0.009, x + 0.009, y + height - 0.05, z + 0.009, tint, 'td');
  }
}

/** A white wooden fence. */
function pickets(b: Builder, x0: number, x1: number, y: number, z: number): void {
  for (const h of [0.22, 0.68]) b.box('paint', x0, y + h, z - 0.05, x1, y + h + 0.08, z - 0.015, '', { tint: PAINTED, density: 5 });
  const count = Math.round((x1 - x0) / 0.145);
  const w = 0.045;
  for (let i = 0; i < count; i++) {
    const x = x0 + ((x1 - x0) * (i + 0.5)) / count;
    const o = { tint: PAINTED, chart: b.dot([x, y + 0.5, z + 0.03]) };
    b.box('paint', x - w, y + 0.06, z - 0.015, x + w, y + 0.86, z + 0.01, 'td', o);
    b.quad('paint', [x - w, y + 0.86, z + 0.01], [x + w, y + 0.86, z + 0.01], [x, y + 0.94, z + 0.01], [x, y + 0.94, z + 0.01], o);
    b.quad('paint', [x + w, y + 0.86, z - 0.015], [x - w, y + 0.86, z - 0.015], [x, y + 0.94, z - 0.015], [x, y + 0.94, z - 0.015], o);
  }
}

function fencePost(b: Builder, x: number, y: number, z: number): void {
  b.box('paint', x - 0.065, y, z - 0.065, x + 0.065, y + 1.02, z + 0.065, 'd', { tint: PAINTED, density: 7 });
  b.box('paint', x - 0.09, y + 1.02, z - 0.09, x + 0.09, y + 1.07, z + 0.09, '', { tint: PAINTED, density: 5 });
}

/** A canvas shade over a shop window, in stripes. */
function awning(b: Builder, x0: number, x1: number, y: number, tint: V3): void {
  const out = 1.25;
  const drop = 0.5;
  const stripes = Math.max(3, Math.round((x1 - x0) / 0.36)) | 1;
  for (let i = 0; i < stripes; i++) {
    const a = x0 + ((x1 - x0) * i) / stripes;
    const c = x0 + ((x1 - x0) * (i + 1)) / stripes;
    const o = { tint: i % 2 ? CREAM : tint, density: 4 };
    b.quad('cloth', [a, y - drop, out], [c, y - drop, out], [c, y, 0.12], [a, y, 0.12], o);
    b.quad('cloth', [a, y - drop - 0.2, out + 0.01], [c, y - drop - 0.2, out + 0.01], [c, y - drop, out], [a, y - drop, out], o);
  }
  for (const x of [x0 + 0.02, x1 - 0.02]) b.bar('metal', x - 0.015, y - drop - 0.02, 0, x + 0.015, y - drop + 0.01, out, IRON);
}

function pipe(b: Builder, x: number, y0: number, y1: number): void {
  b.tube('metal', x, 0.08, y0, y1, 0.04, 0.04, 8, { tint: BLACK, density: 2, cap: false });
}

function chimney(b: Builder, x: number, z: number, y0: number, y1: number, mat: Mat, far: boolean): void {
  const density = far ? 1 : 4;
  b.box(mat, x - 0.5, y0, z - 0.32, x + 0.5, y1, z + 0.32, 'td', { density });
  b.box('stone', x - 0.56, y1, z - 0.38, x + 0.56, y1 + 0.12, z + 0.38, '', { density });
  if (!far) for (const dx of [-0.25, 0.25]) b.tube('brick', x + dx, z, y1 + 0.12, y1 + 0.5, 0.13, 0.1, 10, { density: 2, tint: [1.2, 0.9, 0.8] });
}

// ── Buildings ────────────────────────────────────────────────

interface House {
  x: number;
  z: number;
  turn?: number;
  w: number;
  d: number;
  floors: number;
  wall: Mat;
  tint?: V3;
  /** Window frames. */
  trim?: V3;
  seed: number;
  ground: 'door' | 'shops' | 'shop-open' | 'plain';
  door?: { x: number; tint: V3 };
  shops?: Shop[];
  roof: 'flat' | 'pitched';
  /** Buildings in the back have no small details. */
  far?: boolean;
  floorHeight?: number;
  groundHeight?: number;
}

interface Shop {
  /** Row of the sign picture. */
  sign: number;
  paint: V3;
  /** Which shop can be seen through the window. */
  view: number;
  awning?: V3;
}

interface Opening {
  hole: Hole;
  kind: 'window' | 'door' | 'shop' | 'open';
  shop?: Shop | undefined;
}

function house(b: Builder, h: House): void {
  const random = randomFrom(h.seed);
  const { tint } = h;
  const trim = h.trim ?? PAINTED;
  const far = h.far ?? false;
  const fh = h.floorHeight ?? 3.05;
  const gh = h.groundHeight ?? 3.3;
  const pitched = h.roof === 'pitched';
  const top = gh + fh * (h.floors - 1);
  const wallTop = top + (pitched ? 0.1 : 0.75);
  const half = h.w / 2;

  b.at(h.x, h.z, h.turn ?? 0, () => {
    const openings: Opening[] = [];
    const bays = Math.max(2, Math.round(h.w / 2.9));
    const bay = (i: number): number => -half + (h.w * (i + 0.5)) / bays;
    const shops = h.shops ?? [];

    if (h.ground === 'door') {
      const dx = h.door?.x ?? 0;
      openings.push({ hole: holeAt(dx, h.floorHeight ? 0.5 : 0.3, 1.1, 2.45), kind: 'door' });
      for (let i = 0; i < bays; i++) if (Math.abs(bay(i) - dx) > 1.4) openings.push({ hole: holeAt(bay(i), 1.05, 1.3, 1.6), kind: 'window' });
    } else if (h.ground === 'shops') {
      shops.forEach((shop, i) => openings.push({ hole: holeAt(-half + (h.w * (i + 0.5)) / shops.length, 0.15, h.w / shops.length - 0.5, 2.6), kind: 'shop', shop }));
    } else if (h.ground === 'shop-open') {
      openings.push({ hole: { x0: -half + 0.35, x1: 0.95, y0: 0, y1: 2.75 }, kind: 'open' });
      openings.push({ hole: { x0: 1.4, x1: half - 0.3, y0: 0.15, y1: 2.75 }, kind: 'shop', shop: shops[1] });
    } else {
      for (let i = 0; i < bays; i++) openings.push({ hole: holeAt(bay(i), 1.1, 1.2, 1.5), kind: 'window' });
    }
    for (let f = 1; f < h.floors; f++) {
      const y = gh + fh * (f - 1);
      // Windows get a little shorter on the way up.
      for (let i = 0; i < bays; i++) openings.push({ hole: holeAt(bay(i), y + 0.75, 1.1, f === 1 ? 1.75 : 1.55), kind: 'window' });
    }

    b.wall(h.wall, -half, half, 0, wallTop, openings.map((x) => x.hole), { tint, density: far ? 1.2 : 6 });
    for (const { hole, kind, shop } of openings) {
      if (kind === 'window') {
        if (far) farWindow(b, hole, random);
        else windowIn(b, h.wall, hole, trim, random, tint);
      } else if (kind === 'door') doorIn(b, h.wall, hole, h.door?.tint ?? NAVY, tint);
      else if (kind === 'shop' && shop) shopfront(b, hole, shop.paint, shop.view);
    }

    if (!far) {
      // A stone band above the ground floor, and a plinth to stand on
      if (shops.length > 0) b.box('stone', -half - 0.05, gh - 0.12, 0, half + 0.05, gh + 0.02, 0.2, 'b', { density: 4 });
      else if (h.wall !== 'siding') {
        const door = openings.find((x) => x.kind === 'door')?.hole;
        for (const [a, c] of door ? [[-half, door.x0 - 0.02], [door.x1 + 0.02, half]] as const : [[-half, half]] as const) b.box('stone', a, 0, 0, c, 0.42, 0.04, 'bd', { density: 4 });
      }
    }

    for (const side of [1, 3]) {
      b.at(side === 1 ? half : -half, -h.d / 2, side, () => {
        const holes: Hole[] = [];
        for (let f = 0; f < h.floors; f++) {
          const y = f === 0 ? 0 : gh + fh * (f - 1);
          for (const x of h.d > 8 ? [-h.d / 4, h.d / 4] : [0]) if (random() < 0.7 && !(f === 0 && h.ground === 'shop-open')) holes.push(holeAt(x, y + 0.95, 1, 1.45));
        }
        b.wall(h.wall, -h.d / 2, h.d / 2, 0, wallTop, holes, { tint, density: far ? 1 : 4 });
        for (const hole of holes) {
          if (far) farWindow(b, hole, random);
          else windowIn(b, h.wall, hole, trim, random, tint);
        }
        if (!far) pipe(b, h.d / 2 - 0.4, 0.2, top);
      });
    }
    b.quad(h.wall, [half, 0, -h.d], [-half, 0, -h.d], [-half, wallTop, -h.d], [half, wallTop, -h.d], { tint, density: 1 });

    if (pitched) pitchedRoof(b, h, half, wallTop, trim);
    else flatRoof(b, h, half, top, wallTop, random);

    const open = h.ground === 'shop-open';
    shops.forEach((shop, i) => {
      const x0 = (open ? [-half + 0.15, 1.2][i] : -half + (h.w * i) / shops.length + 0.12) ?? 0;
      const x1 = (open ? [1.1, half - 0.1][i] : -half + (h.w * (i + 1)) / shops.length - 0.12) ?? 1;
      sign(b, x0, x1, 2.86, 3.44, 0.14, shop.sign, shop.paint);
      if (shop.awning) awning(b, x0 + 0.1, x1 - 0.1, 2.84, shop.awning);
    });
  });
}

function flatRoof(b: Builder, h: House, half: number, top: number, wallTop: number, random: () => number): void {
  const far = h.far ?? false;
  const density = far ? 1 : 4;
  b.quad('concrete', [-half, top, 0], [half, top, 0], [half, top, -h.d], [-half, top, -h.d], { density: 1.5 });
  b.quad(h.wall, [half, top, -0.25], [-half, top, -0.25], [-half, wallTop, -0.25], [half, wallTop, -0.25], { tint: h.tint, density: 1.5 });
  // A cornice in three steps, each further out than the one below
  b.box('stone', -half - 0.04, wallTop - 0.5, 0, half + 0.04, wallTop - 0.4, 0.07, 'b', { density });
  if (!far) {
    const blocks = Math.round(h.w / 0.5);
    for (let i = 0; i <= blocks; i++) {
      const x = -half + 0.06 + ((h.w - 0.12) * i) / blocks;
      b.bar('stone', x - 0.06, wallTop - 0.2, 0, x + 0.06, wallTop - 0.02, 0.2, WHITE, 'bt');
    }
  }
  b.box('stone', -half - 0.15, wallTop - 0.02, -0.27, half + 0.15, wallTop + 0.1, 0.28, '', { density });
  b.box('stone', -half - 0.2, wallTop + 0.1, -0.27, half + 0.2, wallTop + 0.18, 0.34, '', { density });
  for (const side of [1, 3])
    b.at(side === 1 ? half : -half, -h.d / 2, side, () => {
      b.box('stone', -h.d / 2, wallTop, -0.25, h.d / 2, wallTop + 0.12, 0.08, '', { density: 1.5 });
    });
  chimney(b, -half + 0.9, -h.d * (0.35 + random() * 0.3), top, wallTop + 1.1, h.wall, far);
  if (!far) b.box('metal', half - 3.2, top, -h.d * 0.7, half - 1.6, top + 1.1, -h.d * 0.5, 'd', { tint: [0.5, 0.5, 0.5], density: 3 });
}

function pitchedRoof(b: Builder, h: House, half: number, y: number, trim: V3): void {
  const far = h.far ?? false;
  const slope = 0.72;
  const eave = 0.35;
  const side = 0.22;
  const middle = -h.d / 2;
  const ridge = y + (h.d / 2) * slope;
  const low = y - eave * slope;
  const o = { density: far ? 1 : 3 };
  const thick = 0.1;
  const [l, r] = [-half - side, half + side];
  b.quad('slate', [l, low + thick, eave], [r, low + thick, eave], [r, ridge + thick, middle], [l, ridge + thick, middle], o);
  b.quad('slate', [r, low + thick, -h.d - eave], [l, low + thick, -h.d - eave], [l, ridge + thick, middle], [r, ridge + thick, middle], o);
  // Underside, so the overhang throws a shadow and looks solid from below
  b.quad('paint', [r, low, eave], [l, low, eave], [l, y, 0], [r, y, 0], { tint: trim, density: 3 });
  for (const x of [-half, half]) {
    // The triangle of wall below the roof
    if (x > 0) b.quad(h.wall, [x, y, 0], [x, y, -h.d], [x, ridge, middle], [x, ridge, middle], { tint: h.tint, density: far ? 1 : 3 });
    else b.quad(h.wall, [x, y, -h.d], [x, y, 0], [x, ridge, middle], [x, ridge, middle], { tint: h.tint, density: far ? 1 : 3 });
    // Boards along the slanted edge
    const e = x > 0 ? r : l;
    const board = { tint: trim, density: 2 };
    for (const [z0, z1] of [
      [eave, middle],
      [middle, -h.d - eave],
    ] as const) {
      const [a, c] = z0 === eave ? [low, ridge] : [ridge, low];
      const face = (p: number, q: number): void => {
        b.quad('paint', [p, a - 0.12, z0], [p, c - 0.12, z1], [p, c + thick, z1], [p, a + thick, z0], board);
        b.quad('paint', [q, c - 0.12, z1], [q, a - 0.12, z0], [q, a + thick, z0], [q, c + thick, z1], board);
      };
      if (x > 0) face(e, e - 0.05);
      else face(e + 0.05, e);
    }
  }
  b.box('metal', l, low - 0.03, eave, r, low + 0.09, eave + 0.11, '', { tint: BLACK, density: 3 });
  b.box('slate', l, ridge + thick - 0.04, middle - 0.1, r, ridge + thick + 0.05, middle + 0.1, 'd', { density: 2, tint: [0.8, 0.8, 0.8] });
  chimney(b, half - 0.75, middle - 0.6, ridge - 1.4, ridge + 0.95, h.wall === 'siding' || h.wall === 'white' ? 'brick' : h.wall, far);
}

/** The sign picture has one sign per row. */
export const SIGN_ROWS = 8;

function sign(b: Builder, x0: number, x1: number, y0: number, y1: number, z: number, row: number, paint: V3): void {
  // Wide signs show more of the plain ends, so the letters are never stretched.
  const used = Math.min(1, (x1 - x0) / (y1 - y0) / 8);
  b.quad('signs', [x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], { uv: [0.5 - used / 2, 1 - (row + 1) / SIGN_ROWS, 0.5 + used / 2, 1 - row / SIGN_ROWS] });
  b.box('paint', x0 - 0.05, y0 - 0.04, 0, x1 + 0.05, y1 + 0.05, z - 0.004, 'b', { tint: paint, density: 3 });
  b.box('paint', x0 - 0.08, y1 + 0.05, 0, x1 + 0.08, y1 + 0.11, z + 0.1, 'b', { tint: paint, density: 3 });
}

function farWindow(b: Builder, h: Hole, random: () => number): void {
  const dim = 0.6 + random() * 0.7;
  const o = { density: 1 };
  reveal(b, 'stone', h, 0.12, o);
  b.quad('glass', [h.x0, h.y0, -0.12], [h.x1, h.y0, -0.12], [h.x1, h.y1, -0.12], [h.x0, h.y1, -0.12], { tint: [dim, dim, dim], density: 1, uv: viewAt(Math.floor(random() * HOME_VIEWS)) });
  const half = (h.y0 + h.y1) / 2;
  b.box('paint', h.x0, half - 0.04, -0.12, h.x1, half + 0.04, -0.07, 'blr', { tint: PAINTED, ...o });
  b.box('stone', h.x0 - 0.1, h.y1, 0, h.x1 + 0.1, h.y1 + 0.2, 0.03, 'b', o);
  b.box('stone', h.x0 - 0.1, h.y0 - 0.1, 0, h.x1 + 0.1, h.y0, 0.08, 'b', o);
}

/** The inside of the pharmacy, seen through its open front. */
function pharmacy(b: Builder, x0: number, x1: number): void {
  const random = randomFrom(77);
  const y0 = 0.18;
  const y1 = 2.95;
  const back = -4.2;
  const o = { density: 5 };
  b.quad('terrazzo', [x0, y0, 0.02], [x1, y0, 0.02], [x1, y0, back], [x0, y0, back], o);
  b.quad('granite', [x0, 0, 0.02], [x1, 0, 0.02], [x1, y0, 0.02], [x0, y0, 0.02], o);
  b.quad('wash', [x0, y1, back], [x1, y1, back], [x1, y1, 0], [x0, y1, 0], o);
  b.quad('wash', [x0, y0, back], [x1, y0, back], [x1, y1, back], [x0, y1, back], o);
  b.quad('wash', [x0, y0, 0], [x0, y0, back], [x0, y1, back], [x0, y1, 0], o);
  b.quad('wash', [x1, y0, back], [x1, y0, 0], [x1, y1, 0], [x1, y1, back], o);
  for (const x of [x0 + 1.4, x1 - 1.4]) {
    b.box('lamp', x - 0.62, y1 - 0.09, -2.06, x + 0.62, y1 - 0.04, -1.98, 't', { density: 3 });
    b.box('paint', x - 0.66, y1 - 0.04, -2.08, x + 0.66, y1, -1.96, 't', { tint: CREAM, density: 3 });
  }

  /** A row of packets. u and v pick one of 8 x 4 designs. */
  const packets = (x: number, y: number, w: number, h: number, zBack: number, zFront: number, u: number, v: number): void => {
    const chart = b.dot([x + w / 2, y + h * 0.6, zFront + 0.06]);
    b.quad('boxes', [x, y, zFront], [x + w, y, zFront], [x + w, y + h, zFront], [x, y + h, zFront], { uv: [u, v, u + 1 / 8, v + 1 / 4], chart });
    b.box('boxes', x, y, zBack, x + w, y + h, zFront, 'fbd', { uv: [u + 0.005, v + 0.01, u + 0.01, v + 0.02], chart });
  };
  const design = (): [number, number] => [Math.floor(random() * 8) / 8, Math.floor(random() * 4) / 4];

  const shelf = (width: number): void => {
    b.box('paint', 0, y0, 0, 0.03, 2.6, 0.32, 'b', { tint: CREAM, density: 4 });
    b.box('paint', width - 0.03, y0, 0, width, 2.6, 0.32, 'b', { tint: CREAM, density: 4 });
    for (let s = 0; s < 7; s++) {
      const y = y0 + 0.1 + s * 0.35;
      b.box('paint', 0.03, y - 0.025, 0, width - 0.03, y, 0.32, 'blr', { tint: CREAM, density: 4 });
      if (s === 6) continue;
      let x = 0.06;
      while (x < width - 0.2) {
        const w = 0.08 + random() * 0.12;
        const h = 0.1 + random() * 0.17;
        const front = 0.24 + random() * 0.05;
        const [u, v] = design();
        for (let copies = 1 + Math.floor(random() * 3); copies > 0 && x < width - 0.2; copies--) {
          packets(x, y, w, h, 0.06, front, u, v);
          x += w + 0.006;
        }
        if (random() < 0.15) x += 0.1;
      }
    }
  };
  b.at(x0 + 0.05, back + 0.01, 0, () => {
    shelf(x1 - x0 - 0.1);
  });
  b.at(x0 + 0.01, -0.5, 1, () => {
    shelf(-back - 1);
  });
  b.at(x1 - 0.01, back + 0.5, 3, () => {
    shelf(-back - 1);
  });

  // Glass counter
  const c0 = x0 + 0.4;
  const c1 = x1 - 0.95;
  b.box('paint', c0, y0, -1.05, c1, y0 + 0.42, -0.5, 'd', { tint: [0.06, 0.22, 0.14], density: 5 });
  b.box('clear', c0, y0 + 0.42, -1.04, c1, y0 + 0.92, -0.51, 'btd', { density: 4 });
  b.box('paint', c0, y0 + 0.66, -0.98, c1, y0 + 0.675, -0.56, 'b', { tint: CREAM, density: 3 });
  b.box('paint', c0 - 0.02, y0 + 0.92, -1.07, c1 + 0.02, y0 + 0.97, -0.46, '', { tint: CREAM, density: 5 });
  for (let x = c0 + 0.08; x < c1 - 0.24; ) {
    const w = 0.1 + random() * 0.12;
    const [u, v] = design();
    packets(x, y0 + 0.42, w, 0.15, -0.8, -0.62, u, v);
    packets(x, y0 + 0.675, w, 0.15, -0.8, -0.62, u, v);
    x += w + 0.03;
  }
}

/** Dad's house: a white wooden house with a garden, a fence and his chair on the porch. */
function dadsHouse(b: Builder): void {
  house(b, { x: 19, z: -12.2, w: 11.5, d: 9, floors: 2, wall: 'siding', tint: [1.3, 1.32, 1.38], seed: 5, ground: 'door', door: { x: -0.5, tint: RED }, roof: 'pitched', floorHeight: 3, groundHeight: 3.6 });
  b.at(19, -12.2, 0, () => {
    const deck: V3 = [0.36, 0.34, 0.31];
    b.box('paint', -3.1, 0.42, 0, 3.1, 0.5, 3.04, 'bd', { tint: deck, density: 8 });
    b.box('brick', -3.04, 0.1, 0, 3.04, 0.42, 2.98, 'btd', { density: 8 });
    for (let i = 1; i < 22; i++) b.bar('paint', -3.1 + i * 0.282 - 0.004, 0.5, 0, -3.1 + i * 0.282 + 0.004, 0.502, 3.04, [0.1, 0.09, 0.08], 'blrd');
    b.box('paint', -1.6, 0.1, 3.04, 0.6, 0.32, 3.4, 'bd', { tint: deck, density: 8 });
    // Porch roof
    b.quad('slate', [-3.5, 3.34, 3.5], [3.5, 3.34, 3.5], [3.5, 4, 0], [-3.5, 4, 0], { density: 5 });
    b.box('paint', -3.3, 3.1, 0, 3.3, 3.3, 3.2, 'bt', { tint: PAINTED, density: 7 });
    b.box('metal', -3.5, 3.24, 3.48, 3.5, 3.36, 3.6, '', { tint: PAINTED, density: 3 });
    for (const x of [-3.3, 3.3]) {
      const [front, back, up]: [V3, V3, V3] = [[x, 3.3, 3.2], [x, 3.3, 0], [x, 3.96, 0]];
      if (x > 0) b.quad('siding', front, back, up, up, { density: 4 });
      else b.quad('siding', back, front, up, up, { density: 4 });
    }
    for (const x of [-2.9, -1.8, 0.8, 2.9]) {
      b.box('paint', x - 0.12, 0.5, 2.76, x + 0.12, 0.62, 3, 'd', { tint: PAINTED, density: 8 });
      b.box('paint', x - 0.08, 0.62, 2.8, x + 0.08, 2.98, 2.96, 'td', { tint: PAINTED, density: 7 });
      b.box('paint', x - 0.12, 2.98, 2.76, x + 0.12, 3.1, 3, 't', { tint: PAINTED, density: 8 });
    }
    railing(b, 0.88, 2.82, 0.5, 2.88, 0.8, PAINTED);
    railing(b, -2.82, -1.88, 0.5, 2.88, 0.8, PAINTED);
    b.box('lamp', -0.1, 2.98, 1.4, 0.1, 3.09, 1.6, 't', { density: 3, tint: [0.4, 0.4, 0.4] });
    chair(b, 0.35, 0.9, 0.5);
    // A side table with a mug and a book
    b.box('paint', 1.15, 0.95, 0.75, 1.6, 0.99, 1.2, '', { tint: WOOD, density: 8 });
    for (const x of [1.18, 1.57]) for (const z of [0.78, 1.17]) b.bar('paint', x - 0.018, 0.5, z - 0.018, x + 0.018, 0.95, z + 0.018, WOOD);
    b.tube('metal', 1.27, 0.88, 0.99, 1.085, 0.04, 0.04, 12, { tint: [0.5, 0.12, 0.08], density: 3 });
    b.box('paint', 1.36, 0.99, 0.9, 1.54, 1.02, 1.14, 'd', { tint: NAVY, density: 6 });

    // Garden and path
    b.quad('grass', [-6, 0.152, 5.62], [-1.6, 0.152, 5.62], [-1.6, 0.152, 0], [-6, 0.152, 0], { density: 5 });
    b.quad('grass', [0.6, 0.152, 5.62], [7, 0.152, 5.62], [7, 0.152, 0], [0.6, 0.152, 0], { density: 5 });
    b.quad('plaza', [-1.6, 0.153, 5.8], [0.6, 0.153, 5.8], [0.6, 0.153, 3.3], [-1.6, 0.153, 3.3], { density: 8 });

    // The fence, with the gate standing open
    for (const [x0, x1] of [
      [-6.1, -1.72],
      [0.78, 7.1],
    ] as const) {
      pickets(b, x0, x1, 0.15, 5.7);
      const posts = Math.round((x1 - x0) / 2);
      for (let i = 0; i <= posts; i++) fencePost(b, x0 + ((x1 - x0) * i) / posts, 0.15, 5.7);
    }
    for (const x of [-6.1, 7.1])
      b.at(x, 0, 1, () => {
        pickets(b, -5.7, 0, 0.15, 0);
      });
    for (const x of [-1.68, 0.74])
      b.at(x, 5.66, 1, () => {
        pickets(b, 0.04, 1.05, 0.15, 0);
      });
    // Mailbox
    b.box('paint', 1.22, 0.15, 5.88, 1.3, 1.1, 5.96, 'td', { tint: PAINTED, density: 6 });
    b.box('metal', 1.14, 1.1, 5.78, 1.38, 1.34, 6.12, '', { tint: NAVY, density: 8 });
  });
}

function chair(b: Builder, x: number, z: number, y: number): void {
  const o = { tint: WOOD, density: 10 };
  const w = 0.28;
  b.box('paint', x - w, y + 0.4, z - 0.25, x + w, y + 0.44, z + 0.27, '', o);
  for (const side of [-w, w]) {
    b.box('paint', x + side - 0.022, y, z + 0.2, x + side + 0.022, y + 0.64, z + 0.245, '', o);
    b.box('paint', x + side - 0.022, y, z - 0.27, x + side + 0.022, y + 0.98, z - 0.225, '', o);
    b.box('paint', x + side - 0.035, y + 0.64, z - 0.26, x + side + 0.035, y + 0.67, z + 0.28, '', o);
  }
  for (let i = 0; i < 6; i++) {
    const left = x - w + 0.07 + i * 0.08;
    b.box('paint', left, y + 0.5, z - 0.262, left + 0.045, y + 0.92, z - 0.24, '', o);
  }
  b.box('paint', x - w, y + 0.9, z - 0.27, x + w, y + 0.99, z - 0.23, '', o);
}

function bench(b: Builder, x: number, z: number, turn: number): void {
  const wood = { tint: [0.3, 0.15, 0.07] as V3, density: 6 };
  b.at(x, z, turn, () => {
    for (const side of [-0.75, 0.75]) {
      b.box('concrete', side - 0.06, 0.1, -0.22, side + 0.06, 0.55, 0.24, 'd', { density: 8 });
      b.box('concrete', side - 0.06, 0.55, -0.28, side + 0.06, 0.98, -0.18, 'd', { density: 8 });
    }
    for (let i = 0; i < 4; i++) b.box('paint', -0.95, 0.55, -0.2 + i * 0.115, 0.95, 0.59, -0.105 + i * 0.115, '', wood);
    for (let i = 0; i < 3; i++) b.box('paint', -0.95, 0.67 + i * 0.12, -0.18, 0.95, 0.76 + i * 0.12, -0.145, '', wood);
  });
}

/** A phone box in Huddle's colours. Huddle works next to it. */
function phoneBooth(b: Builder, x: number, z: number): void {
  b.at(x, z, 0, () => {
    const o = { tint: [0.02, 0.075, 0.07] as V3, density: 10 };
    const s = 0.55;
    const y = 0.15;
    b.box('stone', -s - 0.08, y, -s - 0.08, s + 0.08, y + 0.1, s + 0.08, 'd', { density: 8 });
    for (const px of [-s, s]) for (const pz of [-s, s]) b.box('paint', px - 0.05, y + 0.1, pz - 0.05, px + 0.05, 2.35, pz + 0.05, 'td', o);
    b.box('paint', -s - 0.05, 2.35, -s - 0.05, s + 0.05, 2.75, s + 0.05, '', o);
    b.box('paint', -s - 0.1, 2.75, -s - 0.1, s + 0.1, 2.82, s + 0.1, '', o);
    b.box('paint', -s + 0.05, 2.82, 0.05 - s, s - 0.05, 2.9, s - 0.05, '', o);
    for (let side = 0; side < 4; side++) {
      b.at(0, 0, side, () => {
        b.quad('signs', [-s + 0.02, 2.4, s + 0.055], [s - 0.02, 2.4, s + 0.055], [s - 0.02, 2.7, s + 0.055], [-s + 0.02, 2.7, s + 0.055], { uv: [0.28, 1 - 7 / SIGN_ROWS, 0.72, 1 - 6 / SIGN_ROWS] });
        if (side === 1) return;
        b.box('paint', -s + 0.05, y + 0.1, s - 0.025, s - 0.05, 0.6, s + 0.025, 'd', o);
        for (const h of [1.03, 1.47, 1.91]) b.box('paint', -s + 0.05, h - 0.014, s - 0.014, s - 0.05, h + 0.014, s + 0.014, '', o);
        for (const px of [-0.17, 0.17]) b.bar('paint', px - 0.013, 0.6, s - 0.013, px + 0.013, 2.35, s + 0.013, o.tint, 'td');
        b.quad('clear', [-s + 0.05, 0.6, s], [s - 0.05, 0.6, s], [s - 0.05, 2.35, s], [-s + 0.05, 2.35, s], { density: 5 });
      });
    }
    // A wall phone: body, keypad and receiver
    b.box('metal', -0.2, 1.12, 0.03 - s, 0.2, 1.72, 0.17 - s, 'b', { tint: [0.3, 0.31, 0.32], density: 10 });
    b.box('paint', -0.02, 1.25, 0.17 - s, 0.15, 1.48, 0.19 - s, 'b', { tint: BLACK, density: 10 });
    b.box('paint', -0.02, 1.54, 0.17 - s, 0.15, 1.64, 0.18 - s, 'b', { tint: [0.1, 0.2, 0.18], density: 10 });
    b.box('paint', -0.15, 1.22, 0.17 - s, -0.09, 1.64, 0.24 - s, 'b', { tint: BLACK, density: 10 });
    b.box('lamp', -0.25, 2.31, -0.06, 0.25, 2.34, 0.06, 't', { density: 3, tint: [0.35, 0.35, 0.35] });
  });
}

/** A cast iron street lamp. */
function streetLamp(b: Builder, x: number, z: number): void {
  const o = { tint: BLACK, density: 4 };
  b.tube('metal', x, z, 0.1, 0.75, 0.13, 0.1, 12, o);
  b.tube('metal', x, z, 0.75, 0.85, 0.12, 0.06, 12, o);
  b.tube('metal', x, z, 0.85, 3.9, 0.055, 0.04, 10, { ...o, cap: false });
  b.tube('metal', x, z, 3.9, 4, 0.14, 0.17, 12, o);
  b.tube('paint', x, z, 4, 4.42, 0.13, 0.19, 12, { density: 4, tint: [0.85, 0.82, 0.75], cap: false });
  for (let i = 0; i < 4; i++) {
    const [dx, dz] = [Math.sin((i * Math.PI) / 2) * 0.17, Math.cos((i * Math.PI) / 2) * 0.17];
    b.bar('metal', x + dx - 0.012, 4, z + dz - 0.012, x + dx + 0.012, 4.43, z + dz + 0.012, BLACK, 'td');
  }
  b.tube('metal', x, z, 4.42, 4.66, 0.24, 0.04, 12, o);
}

const SLATS: V3 = [0.3, 0.16, 0.075];

/** A round table and two chairs outside the café. */
function cafeTable(b: Builder, x: number, z: number): void {
  const y = 0.15;
  const o = { tint: BLACK, density: 8 };
  b.tube('metal', x, z, y, y + 0.03, 0.22, 0.2, 14, o);
  b.tube('metal', x, z, y + 0.03, y + 0.71, 0.025, 0.025, 8, { ...o, cap: false });
  b.tube('paint', x, z, y + 0.71, y + 0.74, 0.34, 0.34, 20, { tint: [0.55, 0.53, 0.5], density: 8 });
  b.tube('paint', x + 0.1, z + 0.08, y + 0.74, y + 0.82, 0.03, 0.04, 10, { tint: PAINTED, density: 6 });
  for (const side of [1, 3])
    b.at(x, z, side, () => {
      for (let i = 0; i < 5; i++) b.box('paint', -0.2, y + 0.44, 0.44 + i * 0.08, 0.2, y + 0.46, 0.505 + i * 0.08, '', { tint: SLATS, density: 6 });
      for (const dx of [-0.2, 0.182]) {
        b.bar('metal', dx, y, 0.44, dx + 0.018, y + 0.44, 0.458, BLACK);
        b.bar('metal', dx, y, 0.83, dx + 0.018, y + 0.85, 0.848, BLACK);
      }
      for (let i = 0; i < 3; i++) b.box('paint', -0.2, y + 0.6 + i * 0.09, 0.815, 0.2, y + 0.66 + i * 0.09, 0.83, '', { tint: SLATS, density: 6 });
    });
}

function planter(b: Builder, x: number, z: number): void {
  b.box('paint', x - 0.3, 0.15, z - 0.3, x + 0.3, 0.68, z + 0.3, 'd', { tint: [0.07, 0.075, 0.08], density: 8 });
}

function litterBin(b: Builder, x: number, z: number): void {
  const o = { tint: [0.04, 0.07, 0.055] as V3, density: 6 };
  b.tube('metal', x, z, 0.15, 0.95, 0.22, 0.24, 14, o);
  b.tube('metal', x, z, 1.02, 1.1, 0.26, 0.2, 14, o);
  for (const dx of [-0.2, 0.2]) b.bar('metal', x + dx - 0.015, 0.95, z - 0.015, x + dx + 0.015, 1.02, z + 0.015, BLACK);
}

/** A hoop to lock bicycles to. */
function bikeStand(b: Builder, x: number, z: number): void {
  for (const dz of [-0.35, 0.35]) b.tube('metal', x, z + dz, 0.15, 0.9, 0.025, 0.025, 8, { tint: [0.5, 0.5, 0.5], density: 4, cap: false });
  b.bar('metal', x - 0.025, 0.88, z - 0.375, x + 0.025, 0.93, z + 0.375, [0.5, 0.5, 0.5]);
}

function ground(b: Builder): void {
  const end = 66;
  const earth: V3 = [0.75, 0.75, 0.72];
  // Cut into pieces, so the light map stays sharp where the story happens.
  for (let x = -end; x < end; x += 22) {
    const near = x >= -44 && x < 44;
    b.quad('road', [x, 0, 3.5], [x + 22, 0, 3.5], [x + 22, 0, -3.5], [x, 0, -3.5], { density: near ? 5 : 2 });
    b.quad('pavement', [x, 0.15, -3.62], [x + 22, 0.15, -3.62], [x + 22, 0.15, -7.4], [x, 0.15, -7.4], { density: near ? 7 : 2 });
    b.quad('pavement', [x, 0.15, 5.7], [x + 22, 0.15, 5.7], [x + 22, 0.15, 3.62], [x, 0.15, 3.62], { density: near ? 6 : 2 });
    b.quad('concrete', [x, 0, -7.4], [x + 22, 0, -7.4], [x + 22, 0, -50], [x, 0, -50], { density: 1.5, tint: earth });
    b.quad('concrete', [x, 0.02, 44], [x + 22, 0.02, 44], [x + 22, 0.02, 24], [x, 0.02, 24], { density: 1, tint: earth });
  }
  // Stone kerbs
  for (let i = 0; i < 147; i++) {
    const x = -end + i * 0.9;
    const shade = 0.8 + ((i * 7) % 5) * 0.06;
    const o: QuadOptions = { tint: [shade, shade, shade], density: 3 };
    b.box('stone', x, 0, -3.64, x + 0.895, 0.16, -3.5, 'blrd', o);
    b.box('stone', x, 0, 3.5, x + 0.895, 0.16, 3.64, 'flrd', o);
  }
  for (let x = -end + 2; x < end; x += 5) if (x < -4 || x > 1.5) b.quad('line', [x, 0.006, 0.06], [x + 2.2, 0.006, 0.06], [x + 2.2, 0.006, -0.06], [x, 0.006, -0.06], { density: 3 });
  for (let i = 0; i < 6; i++) {
    const z = -2.9 + i * 1.05;
    b.quad('line', [-2.2, 0.006, z + 0.55], [1.2, 0.006, z + 0.55], [1.2, 0.006, z], [-2.2, 0.006, z], { density: 4 });
  }
  // The park and its little square
  for (const x of [-66, -36, 6, 36]) b.quad('grass', [x, 0.1, 24], [x + 30, 0.1, 24], [x + 30, 0.1, 5.7], [x, 0.1, 5.7], { density: 4 });
  b.quad('grass', [-6, 0.1, 24], [6, 0.1, 24], [6, 0.1, 13], [-6, 0.1, 13], { density: 4 });
  b.quad('plaza', [-6, 0.15, 13], [6, 0.15, 13], [6, 0.15, 5.7], [-6, 0.15, 5.7], { density: 8 });
  for (const x of [-66, -36, 6.2, 36]) {
    b.box('brick', x, 0, 5.7, x < 0 ? Math.min(x + 30, -6.2) : x + 30, 0.42, 5.92, 'd', { density: 4 });
    b.box('stone', x, 0.42, 5.66, x < 0 ? Math.min(x + 30, -6.2) : x + 30, 0.48, 5.96, 'd', { density: 4 });
  }
  for (const x of [-6.1, 6.1]) b.box('brick', x - 0.1, 0, 5.7, x + 0.1, 0.3, 13, 'd', { density: 5 });
  b.box('brick', -6.2, 0, 13, 6.2, 0.3, 13.2, 'd', { density: 5 });
  // Steps and pots in front of the town houses
  for (const x of [-29.6, -18.2]) b.box('stone', x - 0.95, 0.1, -7.2, x + 0.95, 0.3, -6.75, 'bd', { density: 8 });
  for (const x of [-23.1, -16.2, -34.6]) planter(b, x, -6.75);
}

export function buildTown(): Town {
  const b = new Builder();
  ground(b);
  for (const x of [-52, -36.5, -14.4, 12.9, 25.4, 43]) streetLamp(b, x, -3.95);
  for (const x of [-43, -31, -8.5, 8.5, 36, 52]) streetLamp(b, x, 4.05);
  phoneBooth(b, -1.3, 8.4);
  bench(b, 4.6, 9.2, 3);
  bench(b, -4.9, 10.8, 1);
  bench(b, -16, 7.4, 2);
  bench(b, 17, 7.4, 2);
  cafeTable(b, -12.3, -5.75);
  cafeTable(b, -10.4, -5.8);
  litterBin(b, 6.9, 5.1);
  litterBin(b, -13.5, -4.0);
  for (const x of [-5.4, -4.6, -3.8]) bikeStand(b, x, -5.8);

  // The far side of the street, where the story happens
  house(b, { x: -31, z: -7.2, w: 8.6, d: 9, floors: 2, wall: 'cream', seed: 3, ground: 'door', door: { x: 1.4, tint: NAVY }, roof: 'pitched' });
  house(b, { x: -19.5, z: -7.2, w: 9.6, d: 10, floors: 3, wall: 'brick', seed: 12, ground: 'door', door: { x: 1.3, tint: GREEN }, roof: 'pitched' });
  house(b, {
    x: -7.8,
    z: -6.4,
    w: 11.2,
    d: 11,
    floors: 4,
    wall: 'brown',
    tint: [1.5, 1.4, 1.35],
    trim: BLACK,
    seed: 21,
    ground: 'shops',
    roof: 'flat',
    groundHeight: 3.7,
    shops: [
      { sign: 1, paint: [0.06, 0.045, 0.035], view: 0, awning: [0.3, 0.03, 0.03] },
      { sign: 2, paint: NAVY, view: 1 },
      { sign: 3, paint: [0.4, 0.33, 0.22], view: 2 },
    ],
  });
  house(b, {
    x: 5,
    z: -6.4,
    w: 9.6,
    d: 10,
    floors: 3,
    wall: 'rose',
    tint: [1.1, 1.05, 1],
    seed: 8,
    ground: 'shop-open',
    roof: 'flat',
    groundHeight: 3.7,
    shops: [
      { sign: 0, paint: [0.02, 0.16, 0.09], view: 0 },
      { sign: 4, paint: [0.16, 0.22, 0.2], view: 3 },
    ],
  });
  b.at(5, -6.4, 0, () => {
    pharmacy(b, -4.45, 0.95);
  });
  dadsHouse(b);
  house(b, { x: 32, z: -6.4, w: 9, d: 10, floors: 3, wall: 'brick', tint: [0.85, 0.85, 0.9], seed: 31, ground: 'door', door: { x: 1.2, tint: BLACK }, roof: 'flat' });
  house(b, {
    x: 43.5,
    z: -6.4,
    w: 11.5,
    d: 11,
    floors: 4,
    wall: 'white',
    trim: BLACK,
    seed: 44,
    ground: 'shops',
    roof: 'flat',
    groundHeight: 3.7,
    shops: [
      { sign: 5, paint: GREEN, view: 3, awning: GREEN },
      { sign: 2, paint: NAVY, view: 1 },
      { sign: 1, paint: BLACK, view: 0 },
    ],
  });
  house(b, {
    x: -43,
    z: -6.4,
    w: 11.5,
    d: 11,
    floors: 3,
    wall: 'rose',
    seed: 52,
    ground: 'shops',
    roof: 'flat',
    groundHeight: 3.7,
    shops: [
      { sign: 3, paint: RED, view: 2 },
      { sign: 5, paint: GREEN, view: 3 },
      { sign: 4, paint: BLACK, view: 3 },
    ],
  });
  house(b, { x: -56, z: -6.4, w: 12, d: 11, floors: 4, wall: 'brown', tint: [1.5, 1.4, 1.35], seed: 61, ground: 'plain', roof: 'flat', far: true });
  house(b, { x: 57, z: -6.4, w: 13, d: 11, floors: 3, wall: 'brick', seed: 63, ground: 'plain', roof: 'pitched', far: true });

  // Behind them, and behind the camera
  const walls: Mat[] = ['brick', 'white', 'brown', 'rose', 'cream', 'brick', 'wash'];
  const wall = (i: number): Mat => walls[i % walls.length] ?? 'brick';
  const roof = (i: number): House['roof'] => (i % 3 === 0 ? 'flat' : 'pitched');
  for (let i = 0; i < 9; i++) {
    const x = -56 + i * 14.5;
    house(b, { x, z: -25 - (i % 2) * 2, w: 12, d: 10, floors: 3 + ((i * 5) % 3), wall: wall(i * 3 + 1), seed: 70 + i, ground: 'plain', roof: roof(i), far: true });
    house(b, { x, z: 26 + (i % 2) * 1.5, turn: 2, w: 12.5, d: 9, floors: 3 + ((i * 4) % 2), wall: wall(i * 2), seed: 90 + i, ground: 'plain', roof: roof(i + 1), far: true });
  }
  // One more row, so no gap shows empty sky
  for (let i = 0; i < 8; i++) house(b, { x: -49 + i * 14.5, z: -40, w: 13.5, d: 8, floors: 4 + (i % 3), wall: wall(i * 2 + 1), seed: 130 + i, ground: 'plain', roof: 'flat', far: true });
  // The street ends at a building on each side
  house(b, { x: -66, z: 2, turn: 1, w: 18, d: 9, floors: 4, wall: 'white', seed: 111, ground: 'plain', roof: 'flat', far: true });
  house(b, { x: 66, z: 2, turn: 3, w: 18, d: 9, floors: 4, wall: 'brick', seed: 112, ground: 'plain', roof: 'flat', far: true });
  return b.finish();
}
