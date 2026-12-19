// Calculates how light bounces around the street, once, so the browser doesn't have to.
//   npm run bake
// Writes public/world/light.webp: sky light, shade and bounced sunlight for every
// surface in src/street/town.ts. Direct sunlight and moving shadows stay live.
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { buildTown, MATERIALS, PLANTS, SUN } from '../src/street/town.ts';
import { GROUND_LIGHT, LIGHT_RANGE, SKY_HORIZON, SKY_ZENITH, SUN_LIGHT } from '../src/street/light.ts';

const RAYS = Number(process.env.RAYS ?? 160);
const town = buildTown();
const { width, height } = town.lightMap;

if (isMainThread) await main();
else work();

async function main() {
  const { default: sharp } = await import('sharp');
  const started = Date.now();
  const count = Math.max(1, availableParallelism() - 2);
  const shared = new SharedArrayBuffer(width * height * 3 * 4);
  const next = new SharedArrayBuffer(4);
  await Promise.all(
    Array.from(
      { length: count },
      () =>
        new Promise((resolve, reject) => {
          const worker = new Worker(new URL(import.meta.url), { workerData: { shared, next } });
          worker.on('error', reject);
          worker.on('exit', resolve);
        }),
    ),
  );
  const light = new Float32Array(shared);
  for (const chart of town.charts) {
    if (!chart.dot) smooth(light, chart);
    pad(light, chart);
  }
  // Stored like a photo (sRGB), so the dark corners keep enough detail.
  const bytes = Buffer.alloc(width * height * 3);
  for (let i = 0; i < bytes.length; i++) {
    const v = Math.min(1, light[i] / LIGHT_RANGE);
    bytes[i] = Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
  }
  // The patches are found from the bottom up.
  const { size } = await sharp(bytes, { raw: { width, height, channels: 3 } }).flip().webp({ quality: 92, smartSubsample: true }).toFile('public/world/light.webp');
  console.log(`light.webp ${width} x ${height}, ${(size / 1e6).toFixed(1)} MB, ${((Date.now() - started) / 1000).toFixed(0)}s with ${count} threads`);
}

/** Evens out the noise inside one patch, without crossing its edges. */
function smooth(light, { x, y, w, h }) {
  for (let pass = 0; pass < 2; pass++) {
    const before = new Float32Array(w * h * 3);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) for (let c = 0; c < 3; c++) before[(j * w + i) * 3 + c] = light[((y + j) * width + x + i) * 3 + c];
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++)
        for (let c = 0; c < 3; c++) {
          let sum = 0;
          let weight = 0;
          const own = before[(j * w + i) * 3 + c];
          for (let dj = -1; dj <= 1; dj++)
            for (let di = -1; di <= 1; di++) {
              const a = i + di;
              const b = j + dj;
              if (a < 0 || b < 0 || a >= w || b >= h) continue;
              const v = before[(b * w + a) * 3 + c];
              const k = Math.exp(-(((v - own) / (0.25 * own + 0.02)) ** 2));
              sum += v * k;
              weight += k;
            }
          light[((y + j) * width + x + i) * 3 + c] = sum / weight;
        }
  }
}

/** Repeats the edge pixels into the margin. */
function pad(light, { x, y, w, h }) {
  for (let j = -1; j <= h; j++)
    for (let i = -1; i <= w; i++) {
      if (i >= 0 && j >= 0 && i < w && j < h) continue;
      const from = ((y + Math.min(h - 1, Math.max(0, j))) * width + x + Math.min(w - 1, Math.max(0, i))) * 3;
      const to = ((y + j) * width + x + i) * 3;
      for (let c = 0; c < 3; c++) light[to + c] = light[from + c];
    }
}

function work() {
  const light = new Float32Array(workerData.shared);
  const next = new Int32Array(workerData.next);
  const { bvh, materialOf, colorOf, normalOf } = scene();
  const crowns = PLANTS.filter((p) => p.kind !== 'bush').map((p) => ({ c: new THREE.Vector3(p.at[0], p.at[1] + 5.4 * p.size, p.at[2]), r: 2.9 * p.size }));
  const sun = new THREE.Vector3(...SUN);
  const ray = new THREE.Ray();
  const back = new THREE.Ray();
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const t = new THREE.Vector3();
  const u = new THREE.Vector3();
  const total = [0, 0, 0];
  const direct = [0, 0, 0];

  /** How much of a ray gets through the leaves. */
  const through = (r, limit) => {
    let open = 1;
    for (const { c, r: radius } of crowns) {
      const along = t.subVectors(c, r.origin).dot(r.direction);
      const squared = t.lengthSq() - along * along;
      if (squared < radius * radius && along > 0 && along - radius < limit) open *= 1 - 0.75 * Math.min(1, (Math.sqrt(radius * radius - squared) * 2) / radius / 1.2);
    }
    return open;
  };

  const trace = (seed) => {
    const hit = bvh.raycastFirst(ray, THREE.DoubleSide, 0.002, 140);
    const open = through(ray, hit ? hit.distance : Infinity);
    const leaf = (1 - open) * 0.1;
    if (!hit) {
      const up = ray.direction.y;
      for (let c = 0; c < 3; c++) total[c] += (up < 0 ? GROUND_LIGHT[c] : SKY_HORIZON[c] + (SKY_ZENITH[c] - SKY_HORIZON[c]) * Math.min(1, up) ** 0.5) * open + leaf * [0.8, 1, 0.4][c];
      return;
    }
    const face = hit.faceIndex;
    const material = materialOf[face];
    const info = MATERIALS[material];
    // Lamps are too small to find by chance. They are added by lamplight() instead.
    if (info.glow) return;
    // What this piece sends back: sunlight if it is in the sun, and an estimate of the rest.
    const facing = normalOf[face * 3] * ray.direction.x + normalOf[face * 3 + 1] * ray.direction.y + normalOf[face * 3 + 2] * ray.direction.z > 0 ? -1 : 1;
    u.set(normalOf[face * 3], normalOf[face * 3 + 1], normalOf[face * 3 + 2]).multiplyScalar(facing);
    const toSun = u.dot(sun);
    let lit = 0;
    if (toSun > 0) {
      back.origin.copy(ray.origin).addScaledVector(ray.direction, hit.distance).addScaledVector(u, 0.004);
      back.direction.copy(sun);
      if (!bvh.raycastFirst(back, THREE.DoubleSide, 0.002, 140)) lit = toSun * through(back, Infinity);
    }
    const ambient = 0.28 + 0.22 * u.y;
    for (let c = 0; c < 3; c++) {
      const albedo = Math.min(0.85, info.albedo[c] * colorOf[face * 3 + c]);
      total[c] += (albedo * ((lit * SUN_LIGHT[c]) / Math.PI + ambient * SKY_ZENITH[c])) * open + leaf * [0.8, 1, 0.4][c];
    }
  };

  const lamps = [];
  for (const part of town.parts) {
    if (!MATERIALS[part.mat].glow) continue;
    for (let v = 0; v < part.position.length; v += 12) {
      const [a, b, c] = [0, 3, 9].map((k) => new THREE.Vector3().fromArray(part.position, v + k));
      const [e1, e2] = [b.sub(a), c.sub(a)];
      const area = e1.clone().cross(e2).length();
      lamps.push({ a, e1, e2, area, n: new THREE.Vector3().fromArray(part.normal, v), glow: MATERIALS[part.mat].glow.map((g, k) => g * part.color[v + k]) });
    }
  }
  /** Light straight from the lamps, with soft shadows. */
  const lamplight = (out, isDot) => {
    for (const lamp of lamps) {
      if (p.distanceToSquared(lamp.a) > 64) continue;
      for (let k = 0; k < 6; k++) {
        back.direction.copy(lamp.a).addScaledVector(lamp.e1, random()).addScaledVector(lamp.e2, random()).sub(p);
        const d = back.direction.length();
        back.direction.divideScalar(d);
        const at = isDot ? 0.25 : n.dot(back.direction);
        const from = -lamp.n.dot(back.direction);
        if (at <= 0 || from <= 0) continue;
        back.origin.copy(p).addScaledVector(isDot ? back.direction : n, 0.02);
        if (bvh.raycastFirst(back, THREE.DoubleSide, 0.002, d - 0.04)) continue;
        for (let c = 0; c < 3; c++) out[c] += (lamp.glow[c] * at * from * lamp.area) / Math.max(0.02, d * d) / 6;
      }
    }
  };

  const corner = (chart, a, b) => {
    const [p0, p1, p2, p3] = chart.corners;
    const at = (k) => (1 - a) * (1 - b) * p0[k] + a * (1 - b) * p1[k] + a * b * p2[k] + (1 - a) * b * p3[k];
    return p.set(at(0), at(1), at(2));
  };
  const tangent = new THREE.Vector3();
  const other = new THREE.Vector3();
  const random = mulberry(Atomics.add(next, 0, 0) + 99);

  for (;;) {
    const from = Atomics.add(next, 0, 16);
    if (from >= town.charts.length) break;
    for (const chart of town.charts.slice(from, from + 16)) {
      for (let j = 0; j < chart.h; j++)
        for (let i = 0; i < chart.w; i++) {
          // Stay a little inside the edges, where another wall may touch this one.
          const a = chart.w > 1 ? 0.015 + (0.97 * i) / (chart.w - 1) : 0.5;
          const b = chart.h > 1 ? 0.015 + (0.97 * j) / (chart.h - 1) : 0.5;
          corner(chart, a, b);
          n.set(...chart.normal);
          tangent.set(Math.abs(n.y) > 0.9 ? 1 : 0, Math.abs(n.y) > 0.9 ? 0 : 1, 0).cross(n).normalize();
          other.crossVectors(n, tangent);
          total.fill(0);
          const rays = chart.dot ? 64 : RAYS;
          const twist = random();
          for (let k = 0; k < rays; k++) {
            const r1 = (k + random()) / rays;
            const angle = Math.PI * 2 * ((k * 0.618034 + twist) % 1);
            if (chart.dot) {
              const y = 1 - 2 * r1;
              const s = Math.sqrt(1 - y * y);
              ray.direction.set(Math.cos(angle) * s, y, Math.sin(angle) * s);
              ray.origin.copy(p).addScaledVector(ray.direction, 0.03);
            } else {
              const s = Math.sqrt(r1);
              ray.direction
                .copy(n)
                .multiplyScalar(Math.sqrt(1 - r1))
                .addScaledVector(tangent, Math.cos(angle) * s)
                .addScaledVector(other, Math.sin(angle) * s);
              ray.origin.copy(p).addScaledVector(n, 0.004);
            }
            trace();
          }
          const at = ((chart.y + j) * width + chart.x + i) * 3;
          for (let c = 0; c < 3; c++) light[at + c] = (total[c] / rays) * Math.PI;
          direct.fill(0);
          lamplight(direct, chart.dot);
          for (let c = 0; c < 3; c++) light[at + c] += direct[c];
        }
    }
  }
  parentPort.close();
}

function scene() {
  const parts = town.parts;
  // Light passes through clear glass.
  const solid = parts.filter((p) => p.mat !== 'clear');
  const triangles = solid.reduce((s, p) => s + p.index.length / 3, 0);
  const position = new Float32Array(triangles * 9);
  const materialOf = new Array(triangles);
  const colorOf = new Float32Array(triangles * 3);
  const normalOf = new Float32Array(triangles * 3);
  let f = 0;
  for (const part of solid)
    for (let i = 0; i < part.index.length; i += 3, f++) {
      for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) position[f * 9 + k * 3 + c] = part.position[part.index[i + k] * 3 + c];
      materialOf[f] = part.mat;
      for (let c = 0; c < 3; c++) {
        colorOf[f * 3 + c] = part.color[part.index[i] * 3 + c];
        normalOf[f * 3 + c] = part.normal[part.index[i] * 3 + c];
      }
    }
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(position, 3));
  // Indirect keeps the triangles in order, so the lists above still match.
  return { bvh: new MeshBVH(geometry, { indirect: true }), materialOf, colorOf, normalOf };
}

function mulberry(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
