import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// A small round town. Huddle stands on the plaza in the middle, a ring road goes around it, and the
// houses sit all the way around the ring, each facing the plaza, with a porch out front. Places
// nobody lives in yet are a café, a corner shop or a little park, so the town is always whole.
// Everyone is at street level, so they can walk to each other on the pavement.

export type Point = [number, number];

export const PLAZA = 5.6;
export const ROAD_IN = 6.6;
export const ROAD_OUT = 9.6;
/** The middle of the pavement around the road, where people walk. */
export const WALK = 10.35;
const PAVEMENT_OUT = 11.1;
/** The floor of the porches, a step up from the ground. */
export const FLOOR = 0.04;

const WIDTH = 6;
const DEPTH = 5;
const FRONT = DEPTH / 2;
const PORCH = 1.7;

export type LotKind = 'home' | 'cafe' | 'shop' | 'park';

export interface Lot {
  kind: LotKind;
  /** Middle of the building on the ground. */
  at: Point;
  /** Turned so the front looks at the plaza. */
  facing: number;
  /** Angle round the town, so routes can follow the ring. */
  angle: number;
  index: number;
  /** The person who lives here, for homes. */
  member: number | null;
}

export interface Town {
  lots: Lot[];
  /** Distance from the middle to the middle of each building. */
  radius: number;
  /** How far the town reaches, for the camera and the shadows. */
  extent: number;
  /** The outer road where the traffic goes. */
  outer: number;
}

const FILLERS: LotKind[] = ['cafe', 'park', 'shop', 'park'];

export function townFor(count: number): Town {
  const people = Math.max(count, 1);
  const lots = Math.max(8, people + Math.ceil(people / 3));
  const radius = Math.max(17.6, (lots * 10.4) / (Math.PI * 2));
  // Homes spread evenly round the ring. The gaps are filled with other places.
  const homes = new Map<number, number>();
  for (let i = 0; i < people; i++) homes.set(Math.round((i * lots) / people), i);
  let filler = 0;
  const list: Lot[] = Array.from({ length: lots }, (_, index) => {
    // The first home sits in front, nearest the camera.
    const angle = (index / lots) * Math.PI * 2;
    const member = homes.get(index) ?? null;
    const kind: LotKind = member !== null ? 'home' : (FILLERS[filler++ % FILLERS.length] ?? 'park');
    return { kind, at: [Math.sin(angle) * radius, Math.cos(angle) * radius] as Point, facing: angle + Math.PI, angle, index, member };
  });
  const outer = radius + 11;
  return { lots: list, radius, extent: outer + 4, outer };
}

/** A spot on a lot, from its own front-facing coordinates (x to the right, z out of the front door) to the world. */
export function onLot(lot: Lot, x: number, z: number): Point {
  const c = Math.cos(lot.facing);
  const s = Math.sin(lot.facing);
  return [lot.at[0] + x * c + z * s, lot.at[1] - x * s + z * c];
}

/** Where people are on their porch: in the chair, standing at the steps, or visiting. */
export const SPOTS = {
  seat: [-1.55, FRONT + 0.75],
  stand: [0.35, FRONT + 1.15],
  guest: [1.25, FRONT + 1.35],
} as const;

/** Straight out from the front door, on the pavement. */
const gateOf = (lot: Lot): Point => [Math.sin(lot.angle) * WALK, Math.cos(lot.angle) * WALK];

/** On the porch, at the top of the steps. */
const stepOf = (lot: Lot): Point => onLot(lot, 0.35, FRONT + PORCH + 0.3);

/**
 * The way from one porch to another on foot: down the garden path, round the pavement the short
 * way, and up the other path. Points every half metre or so, so it can be followed at any speed.
 */
export function route(from: Lot, to: Lot): Point[] {
  const points: Point[] = [onLot(from, ...SPOTS.stand), stepOf(from)];
  const start = from.angle;
  let turn = to.angle - start;
  turn = Math.atan2(Math.sin(turn), Math.cos(turn));
  const steps = Math.max(2, Math.ceil((Math.abs(turn) * WALK) / 0.6));
  points.push(gateOf(from));
  for (let i = 1; i < steps; i++) {
    const a = start + (turn * i) / steps;
    points.push([Math.sin(a) * WALK, Math.cos(a) * WALK]);
  }
  points.push(gateOf(to), stepOf(to), onLot(to, ...SPOTS.guest));
  return points;
}

/** A path with its length, to find the point a share of the way along it. */
export class Way {
  private readonly lengths: number[] = [0];
  readonly total: number;
  constructor(readonly points: Point[]) {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1] ?? [0, 0];
      const b = points[i] ?? [0, 0];
      this.lengths.push((this.lengths[i - 1] ?? 0) + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    this.total = this.lengths.at(-1) ?? 0;
  }
  /** The point, and which way the path goes there. */
  at(share: number): { point: Point; heading: number } {
    const want = THREE.MathUtils.clamp(share, 0, 1) * this.total;
    let i = 1;
    while (i < this.points.length - 1 && (this.lengths[i] ?? 0) < want) i++;
    const a = this.points[i - 1] ?? [0, 0];
    const b = this.points[i] ?? a;
    const span = (this.lengths[i] ?? 0) - (this.lengths[i - 1] ?? 0);
    const t = span > 0 ? (want - (this.lengths[i - 1] ?? 0)) / span : 1;
    return { point: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], heading: Math.atan2(b[0] - a[0], b[1] - a[1]) };
  }
}

// ── Colours ────────────────────────────────────────────────

/** Soft, sunny colours, like a painted model town. */
export const PALETTE = {
  grass: '#9cc46a',
  grassDeep: '#7fae55',
  plaza: '#f1e6d3',
  plazaEdge: '#ddcdb4',
  road: '#6d6f78',
  line: '#f6f1e4',
  pavement: '#d9d1c4',
  path: '#e9dfcd',
  water: '#7cc3d9',
};

const WALLS = ['#f6e7cf', '#cfe0d0', '#f3d2c4', '#d6e2ee', '#f7e3a6', '#e8d7ef', '#f2f0ea', '#e7c9a8'];
const ROOFS = ['#c8644a', '#5c6b7a', '#9a5a46', '#4f5d52', '#b5764e', '#6d5a72'];
const DOORS = ['#3d6b8f', '#a04a3c', '#3f6e52', '#c08a2e', '#5a4a7a', '#2f3b46'];
const AWNINGS = ['#e07a5f', '#3d9a8b', '#e0a030'];

function material(color: THREE.ColorRepresentation, extra: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.88, metalness: 0, ...extra });
}

export function makeMaterials() {
  const cache = new Map<string, THREE.MeshStandardMaterial>();
  const of = (color: string, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => {
    const key = `${color}${JSON.stringify(extra)}`;
    const found = cache.get(key);
    if (found) return found;
    const made = material(color, extra);
    cache.set(key, made);
    return made;
  };
  return {
    wall: (i: number) => of(WALLS[i % WALLS.length] ?? '#f6e7cf'),
    roof: (i: number) => of(ROOFS[(i * 5) % ROOFS.length] ?? '#c8644a', { roughness: 0.75 }),
    door: (i: number) => of(DOORS[(i * 3) % DOORS.length] ?? '#3d6b8f', { roughness: 0.6 }),
    awning: (i: number) => of(AWNINGS[i % AWNINGS.length] ?? '#e07a5f'),
    trim: of('#fbf8f2', { roughness: 0.7 }),
    base: of('#c9bba6'),
    porch: of('#d8c3a3', { roughness: 0.8 }),
    wood: of('#9b7150', { roughness: 0.75 }),
    dark: of('#3b3a3c', { roughness: 0.6 }),
    glass: of('#a9cfe0', { roughness: 0.15, metalness: 0.2, emissive: '#ffd9a0', emissiveIntensity: 0.18 }),
    lamp: of('#fff4dc', { emissive: '#ffc874', emissiveIntensity: 1.6 }),
    hedge: of('#6f9e4a', { roughness: 1 }),
    flowers: (i: number) => of(['#f28fa6', '#f6c453', '#b48cf0', '#f7f2ea'][i % 4] ?? '#f28fa6', { roughness: 1 }),
    stone: of('#bdb3a6'),
    water: of(PALETTE.water, { roughness: 0.1, metalness: 0.1 }),
    plaza: of(PALETTE.plaza),
  };
}
export type Materials = ReturnType<typeof makeMaterials>;

// ── Building ───────────────────────────────────────────────

/** Parts of one material become one mesh, for the whole town at once: a few draw calls in all. */
export class Builder {
  private readonly parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private place = new THREE.Matrix4();

  /** Everything added after this is placed on the lot. */
  on(lot: Lot): this {
    this.place = new THREE.Matrix4().makeRotationY(lot.facing).setPosition(lot.at[0], 0, lot.at[1]);
    return this;
  }
  world(): this {
    this.place = new THREE.Matrix4();
    return this;
  }
  add(m: THREE.Material, geometry: THREE.BufferGeometry): this {
    const g = (geometry.index ? geometry.toNonIndexed() : geometry).applyMatrix4(this.place);
    g.deleteAttribute('uv');
    this.parts.set(m, [...(this.parts.get(m) ?? []), g]);
    return this;
  }
  box(m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, turn = 0): this {
    const g = new THREE.BoxGeometry(w, h, d);
    if (turn) g.rotateY(turn);
    return this.add(m, g.translate(x, y, z));
  }
  cylinder(m: THREE.Material, r: number, h: number, x: number, y: number, z: number, sides = 16, top = r): this {
    return this.add(m, new THREE.CylinderGeometry(top, r, h, sides).translate(x, y, z));
  }
  /** A gable roof: a long triangle along x, peak `h` above `y`. */
  gable(m: THREE.Material, w: number, d: number, h: number, y: number, z = 0): this {
    const shape = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, h)]);
    const g = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
    g.rotateY(Math.PI / 2).translate(-w / 2, y, z);
    return this.add(m, g);
  }
  build(): THREE.Group {
    const group = new THREE.Group();
    for (const [m, list] of this.parts) {
      const merged = mergeGeometries(list);
      const mesh = new THREE.Mesh(merged, m);
      const glows = m instanceof THREE.MeshStandardMaterial && m.emissiveIntensity > 1;
      mesh.castShadow = !glows;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }
}

/** A bench or chair for the porch, seat top about half a metre up. */
function chair(b: Builder, m: Materials, x: number, z: number): void {
  b.box(m.wood, 0.62, 0.07, 0.56, x, FLOOR + 0.44, z - 0.04);
  b.box(m.wood, 0.62, 0.62, 0.07, x, FLOOR + 0.76, z - 0.34);
  for (const [dx, dz] of [[-0.27, -0.29], [0.27, -0.29], [-0.27, 0.2], [0.27, 0.2]] as const) b.box(m.wood, 0.06, 0.44, 0.06, x + dx, FLOOR + 0.22, z + dz);
}

function window2(b: Builder, m: Materials, w: number, h: number, x: number, y: number, z: number, turn = 0): void {
  if (turn) {
    b.box(m.trim, 0.1, h + 0.16, w + 0.16, x, y, z);
    b.box(m.glass, 0.12, h, w, x, y, z);
    return;
  }
  b.box(m.trim, w + 0.16, h + 0.16, 0.1, x, y, z);
  b.box(m.glass, w, h, 0.12, x, y, z);
  b.box(m.trim, 0.06, h, 0.14, x, y, z);
}

/** A home: two floors, a pitched roof, a porch with a chair, a garden path and a little hedge. */
function home(b: Builder, m: Materials, lot: Lot, radius: number): void {
  const i = lot.index;
  const wall = m.wall(i * 3 + 1);
  const tall = i % 3 !== 1;
  const height = tall ? 5 : 3.2;
  b.on(lot);
  b.box(m.base, WIDTH + 0.2, 0.3, DEPTH + 0.2, 0, 0.15, 0);
  b.box(wall, WIDTH, height, DEPTH, 0, 0.3 + height / 2, 0);
  b.box(m.trim, WIDTH + 0.1, 0.12, DEPTH + 0.1, 0, 0.3 + height, 0);
  b.gable(m.roof(i), WIDTH + 0.6, DEPTH + 0.8, tall ? 2.1 : 1.9, 0.3 + height + 0.06);
  // A chimney on one side
  b.box(m.base, 0.6, 1.6, 0.6, i % 2 ? 1.7 : -1.7, 0.3 + height + 1.2, -0.9);
  // Front: a door in the middle-right, windows either side, more above
  b.box(m.trim, 1.2, 2.3, 0.12, 0.35, 1.45, FRONT + 0.02);
  b.box(m.door(i), 1, 2.15, 0.14, 0.35, 1.4, FRONT + 0.03);
  b.box(m.lamp, 0.16, 0.24, 0.12, 1.1, 2.3, FRONT + 0.08);
  window2(b, m, 1.5, 1.2, -1.75, 1.7, FRONT + 0.02);
  window2(b, m, 0.9, 1.2, 2.25, 1.7, FRONT + 0.02);
  if (tall) {
    window2(b, m, 1.4, 1.1, -1.5, 4.1, FRONT + 0.02);
    window2(b, m, 1.4, 1.1, 1.5, 4.1, FRONT + 0.02);
  }
  window2(b, m, 1.4, 1.1, WIDTH / 2 + 0.02, 1.7, -0.6, Math.PI / 2);
  window2(b, m, 1.4, 1.1, -WIDTH / 2 - 0.02, 1.7, -0.6, Math.PI / 2);
  // Porch: a deck at the front, a little roof on two posts, and a chair
  b.box(m.porch, WIDTH - 0.4, 0.14, PORCH, 0, FLOOR - 0.06, FRONT + PORCH / 2);
  b.box(m.trim, WIDTH - 0.2, 0.12, PORCH + 0.35, 0, 2.75, FRONT + PORCH / 2 + 0.05);
  for (const x of [-(WIDTH - 0.6) / 2, (WIDTH - 0.6) / 2]) b.box(m.trim, 0.14, 2.7, 0.14, x, 1.38, FRONT + PORCH - 0.05);
  chair(b, m, SPOTS.seat[0], SPOTS.seat[1]);
  b.box(m.wood, 0.45, 0.04, 0.45, SPOTS.seat[0] + 0.75, FLOOR + 0.5, SPOTS.seat[1]);
  b.box(m.wood, 0.05, 0.5, 0.05, SPOTS.seat[0] + 0.75, FLOOR + 0.25, SPOTS.seat[1]);
  b.cylinder(m.flowers(i), 0.16, 0.22, SPOTS.seat[0] + 0.75, FLOOR + 0.63, SPOTS.seat[1], 10, 0.2);
  // A pot of flowers each side of the steps
  for (const x of [-0.6, 1.3]) {
    b.cylinder(m.wood, 0.2, 0.36, x, FLOOR + 0.18, FRONT + PORCH + 0.2, 10, 0.24);
    b.add(m.flowers(i + 1), new THREE.IcosahedronGeometry(0.26, 1).translate(x, FLOOR + 0.5, FRONT + PORCH + 0.2));
  }
  // Garden: a path to the pavement and a hedge along the front
  const reach = radius - FRONT - PORCH - PAVEMENT_OUT + 0.1;
  b.box(m.base, 1.2, 0.04, reach, 0.35, 0.02, FRONT + PORCH + reach / 2);
  for (const side of [-1, 1]) {
    const len = WIDTH / 2 - 1.1;
    b.box(m.hedge, len, 0.55, 0.45, side * (len / 2 + 1.0) + 0.35, 0.28, FRONT + PORCH + reach - 0.4);
  }
  b.world();
}

/** A café with a striped awning and tables out front, or a corner shop. */
function store(b: Builder, m: Materials, lot: Lot, kind: 'cafe' | 'shop'): void {
  const i = lot.index;
  const w = WIDTH + 1;
  b.on(lot);
  b.box(m.base, w + 0.2, 0.3, DEPTH + 0.2, 0, 0.15, 0);
  b.box(m.wall(i + 4), w, 3.6, DEPTH, 0, 2.1, 0);
  b.box(m.trim, w + 0.3, 0.35, DEPTH + 0.3, 0, 4.05, 0);
  b.box(m.roof(i + 2), w - 1, 1.2, DEPTH - 1.2, 0, 4.6, -0.3);
  // Big shop window and a door
  b.box(m.trim, w - 1.6, 2, 0.12, -0.6, 1.55, FRONT + 0.02);
  b.box(m.glass, w - 1.8, 1.8, 0.14, -0.6, 1.55, FRONT + 0.03);
  b.box(m.door(i + 1), 0.95, 2.2, 0.14, w / 2 - 0.85, 1.4, FRONT + 0.03);
  // A sign board over the window
  b.box(m.awning(i), w - 1.2, 0.55, 0.12, 0, 3.25, FRONT + 0.06);
  // Awning
  const awning = new THREE.BoxGeometry(w - 0.4, 0.08, 1.4);
  awning.rotateX(0.32).translate(0, 2.75, FRONT + 0.62);
  b.add(m.awning(i), awning);
  if (kind === 'cafe') {
    for (const x of [-2.2, 0.2]) {
      b.cylinder(m.trim, 0.42, 0.05, x, 0.78, FRONT + 2.2, 18);
      b.cylinder(m.dark, 0.04, 0.76, x, 0.38, FRONT + 2.2, 8);
      chair(b, m, x - 0.75, FRONT + 2.4);
    }
  } else {
    // Crates of fruit by the door
    for (const [x, color] of [[-2.6, 1], [-1.8, 2], [-1.0, 0]] as const) {
      b.box(m.wood, 0.7, 0.4, 0.5, x, 0.2, FRONT + 0.6);
      b.add(m.flowers(color), new THREE.IcosahedronGeometry(0.28, 1).scale(1.1, 0.5, 0.8).translate(x, 0.42, FRONT + 0.6));
    }
  }
  b.world();
}

/** A pocket park: a pond, a bench, flower beds. Trees are added with the others. */
function park(b: Builder, m: Materials, lot: Lot): void {
  b.on(lot);
  b.cylinder(m.stone, 2.2, 0.16, 0, 0.08, -0.4, 32);
  b.cylinder(m.water, 1.95, 0.1, 0, 0.14, -0.4, 32);
  b.box(m.wood, 1.6, 0.08, 0.5, 0, 0.46, 2.6);
  b.box(m.wood, 1.6, 0.4, 0.07, 0, 0.7, 2.37);
  for (const x of [-0.65, 0.65]) b.box(m.dark, 0.07, 0.44, 0.45, x, 0.22, 2.6);
  for (const [x, z, c] of [[-3, 1.6, 0], [3, 1.4, 1], [-2.6, -2.8, 2], [2.8, -2.6, 3]] as const) {
    b.cylinder(m.base, 0.75, 0.16, x, 0.08, z, 14);
    for (let k = 0; k < 5; k++) b.add(m.flowers(c + k), new THREE.IcosahedronGeometry(0.2, 0).translate(x + Math.sin(k * 1.3) * 0.4, 0.28, z + Math.cos(k * 1.3) * 0.4));
  }
  b.world();
}

export function buildTown(town: Town, m: Materials): THREE.Group {
  const b = new Builder();
  for (const lot of town.lots) {
    if (lot.kind === 'home') home(b, m, lot, town.radius);
    else if (lot.kind === 'park') park(b, m, lot);
    else store(b, m, lot, lot.kind);
  }
  return b.build();
}

/** Where trees grow: between the lots, in the parks, behind the houses, and round the edge. */
export function treeSpots(town: Town, random: () => number): { at: Point; size: number; kind: 0 | 1 }[] {
  const spots: { at: Point; size: number; kind: 0 | 1 }[] = [];
  const n = town.lots.length;
  for (const lot of town.lots) {
    const between = lot.angle + Math.PI / n;
    const r = town.radius - 1 + random() * 2;
    spots.push({ at: [Math.sin(between) * r, Math.cos(between) * r], size: 0.9 + random() * 0.3, kind: random() < 0.5 ? 0 : 1 });
    if (lot.kind === 'park') {
      for (const [x, z] of [[-2.6, -0.2], [2.7, 0.3], [0.2, -3.2]] as const) spots.push({ at: onLot(lot, x, z), size: 0.8 + random() * 0.4, kind: random() < 0.6 ? 1 : 0 });
    }
    const back = onLot(lot, (random() - 0.5) * 5, -5 - random() * 2.5);
    spots.push({ at: back, size: 1 + random() * 0.4, kind: random() < 0.5 ? 0 : 1 });
  }
  // A ring of woods beyond the outer road
  const count = Math.round(town.outer * 7);
  for (let i = 0; i < count; i++) {
    const a = random() * Math.PI * 2;
    const r = town.outer + 3 + Math.pow(random(), 0.8) * 26;
    spots.push({ at: [Math.sin(a) * r, Math.cos(a) * r], size: 0.9 + random() * 0.8, kind: random() < 0.55 ? 0 : 1 });
  }
  // A few between the houses and the outer road
  for (let i = 0; i < n * 2; i++) {
    const a = random() * Math.PI * 2;
    const r = town.radius + 5 + random() * 2.5;
    spots.push({ at: [Math.sin(a) * r, Math.cos(a) * r], size: 0.8 + random() * 0.4, kind: random() < 0.5 ? 0 : 1 });
  }
  return spots;
}
