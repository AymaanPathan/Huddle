import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// The shapes and surfaces of the world. Each is made once and shared by every home.

export interface Spot {
  x: number;
  z: number;
  /** Turned towards the middle. */
  turn: number;
  radius: number;
}

const FIRST_RING = 11;
const RING_GAP = 8.5;
const HOME_WIDTH = 7.4;
/** The front stays open, so every home can be seen. */
const ARC = (205 * Math.PI) / 180;

/** A place for everyone, in rings around the middle. Any number of people fits. */
export function placeHomes(count: number): Spot[] {
  const spots: Spot[] = [];
  for (let ring = 0; spots.length < count; ring++) {
    const radius = FIRST_RING + ring * RING_GAP;
    const room = Math.floor((ARC * radius) / HOME_WIDTH) + 1;
    const here = Math.min(room, count - spots.length);
    const gap = Math.min(ARC / Math.max(1, room - 1), 0.95);
    for (let i = 0; i < here; i++) {
      const angle = -Math.PI / 2 + (i - (here - 1) / 2) * gap;
      const [x, z] = [Math.cos(angle) * radius, Math.sin(angle) * radius];
      spots.push({ x, z, radius, turn: Math.atan2(-x, -z) });
    }
  }
  return spots;
}

/** A box whose texture keeps its real size. `scale` is metres per repeat. */
function box(w: number, h: number, d: number, x: number, y: number, z: number, scale = 2): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(w, h, d);
  const uv = geometry.getAttribute('uv');
  const sizes = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]] as const;
  for (let i = 0; i < uv.count; i++) {
    const [u = 1, v = 1] = sizes[Math.floor(i / 4)] ?? [];
    uv.setXY(i, (uv.getX(i) * u) / scale, (uv.getY(i) * v) / scale);
  }
  return geometry.translate(x, y, z);
}

const merge = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
};

const W = 4.8;
const D = 4;
const H = 2.75;
const RISE = 1.65;
const FRONT = D / 2;

function gable(z: number, out: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-W / 2, 0);
  shape.lineTo(W / 2, 0);
  shape.lineTo(0, RISE);
  const geometry = new THREE.ShapeGeometry(shape);
  if (out < 0) geometry.rotateY(Math.PI);
  return geometry.translate(0, H, z);
}

function roofSide(side: 1 | -1): THREE.BufferGeometry {
  const run = W / 2 + 0.42;
  const slope = Math.atan2(RISE, W / 2);
  const length = run / Math.cos(slope);
  return box(length, 0.14, D + 0.8, 0, 0, 0, 2.4)
    .rotateZ(-side * slope)
    .translate((side * run) / 2, H + RISE - (run / 2) * Math.tan(slope) + 0.06, 0);
}

interface Window {
  x: number;
  y: number;
  w: number;
  h: number;
  /** 0 front, 1 right side, -1 left side. */
  side: 0 | 1 | -1;
}
const WINDOWS: Window[] = [
  { x: -1.35, y: 1.45, w: 1.25, h: 1.25, side: 0 },
  { x: 1.45, y: 1.45, w: 1.05, h: 1.25, side: 0 },
  { x: 0, y: 3.35, w: 0.8, h: 0.8, side: 0 },
  { x: -0.8, y: 1.5, w: 1, h: 1.2, side: 1 },
  { x: 0.9, y: 1.5, w: 1, h: 1.2, side: 1 },
  { x: -0.8, y: 1.5, w: 1, h: 1.2, side: -1 },
  { x: 0.9, y: 1.5, w: 1, h: 1.2, side: -1 },
];

function onWall(w: Window, parts: THREE.BufferGeometry[]): THREE.BufferGeometry[] {
  return parts.map((p) => (w.side === 0 ? p.translate(w.x, w.y, FRONT) : p.rotateY((w.side * Math.PI) / 2).translate((w.side * W) / 2, w.y, w.x)));
}

function frames(w: Window): THREE.BufferGeometry[] {
  const t = 0.09;
  return onWall(w, [
    box(w.w + t * 2, t, 0.14, 0, w.h / 2 + t / 2, 0.03),
    box(w.w + t * 4, t, 0.26, 0, -w.h / 2 - t / 2, 0.08),
    box(t, w.h, 0.14, -w.w / 2 - t / 2, 0, 0.03),
    box(t, w.h, 0.14, w.w / 2 + t / 2, 0, 0.03),
    box(0.05, w.h, 0.08, 0, 0, 0.02),
    box(w.w, 0.05, 0.08, 0, w.h * 0.12, 0.02),
  ]);
}

let shared: ReturnType<typeof makeShapes> | null = null;
export const shapes = () => (shared ??= makeShapes());

function makeShapes() {
  return {
    walls: merge([box(W, H, D, 0, H / 2, 0, 2.2), gable(FRONT, 1).toNonIndexed(), gable(-FRONT, -1).toNonIndexed()].map((g) => (g.index ? g.toNonIndexed() : g))),
    roof: merge([roofSide(1), roofSide(-1)]),
    trim: merge([
      ...WINDOWS.flatMap(frames),
      box(0.11, 2.15, 0.16, -0.38, 1.1, FRONT + 0.03),
      box(0.11, 2.15, 0.16, 0.62, 1.1, FRONT + 0.03),
      box(1.11, 0.11, 0.16, 0.12, 2.2, FRONT + 0.03),
      // Canopy over the door
      box(1.5, 0.08, 0.8, 0.12, 2.42, FRONT + 0.4),
    ]),
    glass: merge(WINDOWS.flatMap((w) => onWall(w, [box(w.w, w.h, 0.02, 0, 0, 0.012)]))),
    door: merge([box(0.9, 2.1, 0.06, 0.12, 1.08, FRONT + 0.02)]),
    stone: merge([box(W + 0.24, 0.22, D + 0.24, 0, 0.1, 0), box(1.6, 0.14, 1, 0.12, 0.07, FRONT + 0.6), box(0.6, 1.7, 0.6, 1.25, H + RISE - 0.1, -0.8)]),
    plot: merge([
      box(W + 0.3, 0.12, 0.3, 0, 0.06, D / 2),
      box(W + 0.3, 0.12, 0.3, 0, 0.06, -D / 2),
      box(0.3, 0.12, D, W / 2, 0.06, 0),
      box(0.3, 0.12, D, -W / 2, 0.06, 0),
    ]),
    strip: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5),
    ring: new THREE.RingGeometry(3.9, 4.12, 64).rotateX(-Math.PI / 2),
    ball: new THREE.SphereGeometry(0.3, 24, 16),
  };
}

const loader = new THREE.TextureLoader();

/** `onLoad` draws a new frame, because the world only draws when something changed. */
export function makeSurfaces(onLoad: () => void) {
  const texture = (file: string, repeat: number, color: boolean): THREE.Texture => {
    const t = loader.load(`/world/surfaces/${file}.webp`, onLoad);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.setScalar(repeat);
    t.anisotropy = 8;
    if (color) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const surface = (file: string, repeat: number, more: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ map: texture(`${file}_diff`, repeat, true), normalMap: texture(`${file}_nor`, repeat, false), roughness: 0.92, ...more });

  const walls = surface('painted_plaster_wall', 1, { color: '#fffaf0' });
  const roof = surface('grey_roof_01', 1);
  const stone = surface('concrete_tiles_02', 1);
  const path = surface('concrete_pavers_02', 1, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const grass = surface('leafy_grass', 1, { transparent: true, color: '#e3f0c4', alphaMap: fadeOut() });
  // The fade covers the ground once, while the grass repeats.
  if (grass.alphaMap) grass.alphaMap.channel = 1;
  return {
    walls,
    roof,
    stone,
    path,
    grass,
    /** Away: the same home without its light. */
    wallsAway: tinted(walls, '#8f98a8'),
    roofAway: tinted(roof, '#8f95a0'),
    trim: new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.6 }),
    glassLit: new THREE.MeshStandardMaterial({ color: '#4a2a10', emissive: '#ffb35c', emissiveIntensity: 1.5, roughness: 0.25 }),
    glassDark: new THREE.MeshStandardMaterial({ color: '#1d2530', roughness: 0.12, metalness: 0.4 }),
    plot: new THREE.MeshStandardMaterial({ color: '#cfc6b6', roughness: 0.95 }),
    lamp: new THREE.MeshStandardMaterial({ color: '#ff8a4a', emissive: '#f0652a', emissiveIntensity: 1.7, roughness: 0.4 }),
    asking: new THREE.MeshBasicMaterial({ color: '#f5a623', map: dashes(), transparent: true, toneMapped: false }),
    doing: new THREE.MeshBasicMaterial({ color: '#1fae6b', toneMapped: false }),
    late: new THREE.MeshBasicMaterial({ color: '#de3f49', toneMapped: false }),
    chosen: new THREE.MeshBasicMaterial({ color: '#f0652a', toneMapped: false, transparent: true, opacity: 0.85 }),
  };
}
export type Surfaces = ReturnType<typeof makeSurfaces>;

function tinted(material: THREE.MeshStandardMaterial, color: string): THREE.MeshStandardMaterial {
  const copy = material.clone();
  copy.color.set(color);
  return copy;
}

function canvas(width: number, height: number, paint: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  const context = element.getContext('2d');
  if (context) paint(context);
  return new THREE.CanvasTexture(element);
}

/** The ground melts into the page instead of ending. */
function fadeOut(): THREE.CanvasTexture {
  return canvas(512, 512, (c) => {
    const fade = c.createRadialGradient(256, 256, 130, 256, 256, 254);
    fade.addColorStop(0, '#fff');
    fade.addColorStop(0.55, '#b0b0b0');
    fade.addColorStop(1, '#000');
    c.fillStyle = fade;
    c.fillRect(0, 0, 512, 512);
  });
}

function dashes(): THREE.CanvasTexture {
  const texture = canvas(4, 32, (c) => {
    c.fillStyle = '#fff';
    c.fillRect(0, 0, 4, 18);
  });
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

export interface Plant {
  kind: 'ash' | 'oak' | 'bush';
  x: number;
  z: number;
  size: number;
  turn: number;
}

/** Bushes at the corners of each home, and trees behind the last ring, where they hide nothing. */
export function placePlants(spots: Spot[]): Plant[] {
  let seed = 11;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const plants: Plant[] = [];
  const outer = spots.at(-1)?.radius ?? FIRST_RING;
  for (const s of spots) {
    /** A place seen from the home: to its side, and towards the middle. */
    const beside = (side: number, front: number) => ({
      x: s.x + Math.cos(s.turn) * side + Math.sin(s.turn) * front,
      z: s.z - Math.sin(s.turn) * side + Math.cos(s.turn) * front,
    });
    for (const side of [-2.9, 2.9]) plants.push({ kind: 'bush', ...beside(side + random() * 0.3, 2.1 + random() * 0.7), size: 0.75 + random() * 0.35, turn: random() * 6 });
    if (s.radius === outer) plants.push({ kind: random() < 0.5 ? 'oak' : 'ash', ...beside(3.4 + random(), -4.2 - random() * 1.6), size: 0.6 + random() * 0.2, turn: random() * 6 });
  }
  return plants;
}
