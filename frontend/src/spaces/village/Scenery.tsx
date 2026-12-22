import { useGLTF } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { roundNormals } from '../../street/leaves.ts';
import { addWind } from '../../street/looks.ts';
import { randomFrom } from '../../street/town.ts';
import { homes, pond, ringRadius, TREE } from './layout';
import type { Home, Point } from './layout';

// Everything in the village that doesn't walk: golden-hour sky, the green, cottages, the old oak,
// the pond, gardens and the woods that close the village off from the rest of the world.

/** Low, warm sun from behind the viewer's left shoulder. */
const SUN = new THREE.Vector3(-0.7, 0.34, 0.62).normalize();
const wind = { value: 0 };

const NOISE = /* glsl */ `
  float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise21(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm21(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * noise21(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
`;

// ── Sky ──────────────────────────────────────────────────────

function makeSky(withSun: boolean): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { time: { value: 0 }, sun: { value: SUN } },
    vertexShader: /* glsl */ `
      varying vec3 vDirection;
      void main() { vDirection = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }`,
    fragmentShader: /* glsl */ `
      uniform float time; uniform vec3 sun;
      varying vec3 vDirection;
      ${NOISE}
      void main() {
        vec3 d = normalize(vDirection);
        float up = max(d.y, 0.0);
        vec3 horizon = vec3(1.0, 0.78, 0.56);
        vec3 middle = vec3(0.95, 0.8, 0.68);
        vec3 zenith = vec3(0.42, 0.58, 0.86);
        vec3 color = mix(horizon, middle, smoothstep(0.0, 0.12, up));
        color = mix(color, zenith, smoothstep(0.08, 0.7, up));
        float s = max(dot(d, sun), 0.0);
        color += vec3(1.0, 0.62, 0.32) * (0.45 * pow(s, 5.0) + 0.6 * pow(s, 40.0));
        vec2 p = d.xz / (up + 0.18);
        float cloud = fbm21(p * 0.9 + time * 0.003);
        float cover = smoothstep(0.52, 0.85, cloud) * smoothstep(0.03, 0.3, up);
        vec3 lit = mix(vec3(1.25, 0.95, 0.75), vec3(1.4, 0.85, 0.6), pow(s, 3.0));
        color = mix(color, lit, cover * 0.55);
        ${withSun ? 'color += vec3(12.0, 8.5, 5.0) * smoothstep(0.9993, 0.9998, s);' : ''}
        if (d.y < 0.0) color = mix(color, vec3(0.42, 0.36, 0.26), smoothstep(0.0, 0.08, -d.y));
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 24), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}

// ── Materials ────────────────────────────────────────────────

const loader = new THREE.TextureLoader();
const textures = new Map<string, THREE.Texture>();

function surface(name: string, kind: 'diff' | 'nor' | 'arm', repeat: [number, number]): THREE.Texture {
  const key = `${name}_${kind}_${repeat.join('x')}`;
  const cached = textures.get(key);
  if (cached) return cached;
  const texture = loader.load(`/world/surfaces/${name}_${kind}.webp`);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(...repeat);
  texture.anisotropy = 8;
  if (kind === 'diff') texture.colorSpace = THREE.SRGBColorSpace;
  textures.set(key, texture);
  return texture;
}

function photoMaterial(name: string, color: THREE.ColorRepresentation, repeat: [number, number], extra: Partial<THREE.MeshStandardMaterialParameters> = {}) {
  return new THREE.MeshStandardMaterial({
    map: surface(name, 'diff', repeat),
    normalMap: surface(name, 'nor', repeat),
    normalScale: new THREE.Vector2(0.7, 0.7),
    color,
    roughness: 0.92,
    ...extra,
  });
}

/** Soft colours a village might really be painted in. */
const WALLS = ['#fbf3e4', '#f3e2c4', '#e9efe6', '#f6e1d8', '#e3ebf2', '#f1e9d2', '#efe0cf'];
const ROOFS = ['#a4553b', '#6c7a86', '#8a4a37', '#6f7d5d', '#9b6a4b', '#5f6670'];
const DOORS = ['#2f5d62', '#7b2e2e', '#33415c', '#5b7553', '#8c5a2b', '#2b4c7e'];

interface Palette {
  wall: THREE.Material;
  roof: THREE.Material;
  door: THREE.Material;
}

function makeShared() {
  const trim = new THREE.MeshStandardMaterial({ color: '#f7f3ea', roughness: 0.6 });
  // Glass that mirrors the sky, with a lamp on somewhere inside.
  const glass = new THREE.MeshStandardMaterial({ color: '#27313b', emissive: '#ffa64d', emissiveIntensity: 0.22, roughness: 0.04, metalness: 0.75, envMapIntensity: 1.6 });
  const stone = photoMaterial('plaster_grey_04', '#c9bfae', [1, 0.3]);
  const brick = photoMaterial('red_brick', '#d9a58c', [0.6, 1]);
  const wood = new THREE.MeshStandardMaterial({ color: '#8a6142', roughness: 0.85 });
  const lamp = new THREE.MeshStandardMaterial({ color: '#fff1d6', emissive: '#ffc777', emissiveIntensity: 2.4 });
  const iron = new THREE.MeshStandardMaterial({ color: '#2b2a28', roughness: 0.5, metalness: 0.6 });
  const paint = (wall: string, i: number): Palette => ({
    wall: new THREE.MeshStandardMaterial({ color: wall, roughness: 0.95, normalMap: surface('white_plaster_02', 'nor', [2, 1.3]), normalScale: new THREE.Vector2(0.6, 0.6), side: THREE.DoubleSide }),
    roof: photoMaterial('grey_roof_01', ROOFS[i % ROOFS.length] ?? '#a4553b', [2.4, 1.4], { roughness: 0.85 }),
    door: new THREE.MeshStandardMaterial({ color: DOORS[(i * 3) % DOORS.length] ?? '#2f5d62', roughness: 0.55 }),
  });
  const palettes = WALLS.map(paint);
  const fallback = paint('#fbf3e4', 0);
  const palette = (i: number): Palette => palettes[i % palettes.length] ?? fallback;
  return { trim, glass, stone, brick, wood, lamp, iron, palette };
}
type Shared = ReturnType<typeof makeShared>;

// ── A cottage ────────────────────────────────────────────────

function box(material: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, shadow = true): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  return mesh;
}

/** A small house: plaster walls, a steep roof, lit windows, a door with a lantern. */
function cottage(home: Home, index: number, shared: Shared): THREE.Group {
  const random = randomFrom(31 + index * 17);
  const palette = shared.palette(index);
  const w = 5.4 + random() * 1.2;
  const d = 4.8;
  const h = 2.7 + (random() < 0.4 ? 0.5 : 0);
  const pitch = THREE.MathUtils.degToRad(38 + random() * 8);
  const over = 0.45;
  const house = new THREE.Group();

  house.add(box(shared.stone, w + 0.16, 0.4, d + 0.16, 0, 0.2, 0));
  house.add(box(palette.wall, w, h, d, 0, 0.4 + h / 2, 0));
  const top = 0.4 + h;

  // Roof: two slabs and the gables under them
  const run = d / 2 + over;
  const rise = Math.tan(pitch);
  const length = run / Math.cos(pitch);
  for (const side of [1, -1]) {
    const slab = box(palette.roof, w + 0.7, 0.16, length, 0, 0, 0);
    slab.position.set(0, top + ((d / 2 - over) * rise) / 2 + 0.06, (side * run) / 2);
    slab.rotation.x = side * pitch;
    house.add(slab);
  }
  const gable = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, (d / 2) * rise)]);
  for (const side of [1, -1]) {
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(gable), palette.wall);
    mesh.position.set((side * w) / 2, top, 0);
    mesh.rotation.y = (side * Math.PI) / 2;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    house.add(mesh);
  }
  // Chimney
  const cx = (random() < 0.5 ? -1 : 1) * (w / 2 - 0.9);
  house.add(box(shared.brick, 0.6, 2.2, 0.6, cx, top + (d / 2) * rise * 0.55, -0.7));
  house.add(box(shared.stone, 0.72, 0.12, 0.72, cx, top + (d / 2) * rise * 0.55 + 1.12, -0.7));

  // The front: a door, two windows, a lantern, flower boxes
  const front = d / 2;
  const doorX = (random() < 0.5 ? -1 : 1) * (0.6 + random() * 0.5);
  house.add(box(shared.trim, 1.22, 2.3, 0.1, doorX, 0.4 + 1.15, front + 0.03));
  house.add(box(palette.door, 1.0, 2.15, 0.12, doorX, 0.4 + 1.08, front + 0.06));
  house.add(box(shared.iron, 0.06, 0.06, 0.1, doorX + 0.34, 0.4 + 1.05, front + 0.14, false));
  house.add(box(shared.stone, 1.5, 0.18, 0.7, doorX, 0.09, front + 0.4));
  house.add(box(shared.lamp, 0.16, 0.24, 0.16, doorX + 0.85, 0.4 + 2.05, front + 0.14, false));
  house.add(box(shared.iron, 0.2, 0.04, 0.2, doorX + 0.85, 0.4 + 2.19, front + 0.14, false));
  const windows = [-doorX * 0.15 + (doorX > 0 ? -1 : 1) * 1.7];
  if (w > 5.9) windows.push(doorX > 0 ? 2.35 : -2.35);
  for (const x of windows) {
    house.add(box(shared.trim, 1.2, 1.3, 0.1, x, 0.4 + 1.55, front + 0.03));
    house.add(box(shared.glass, 1.0, 1.1, 0.1, x, 0.4 + 1.55, front + 0.05, false));
    house.add(box(shared.trim, 0.06, 1.1, 0.12, x, 0.4 + 1.55, front + 0.07, false));
    house.add(box(shared.trim, 1.0, 0.06, 0.12, x, 0.4 + 1.6, front + 0.07, false));
    house.add(box(shared.wood, 1.25, 0.22, 0.28, x, 0.4 + 0.85, front + 0.16));
  }
  // A window in each gable end
  for (const side of [1, -1]) {
    house.add(box(shared.trim, 0.12, 0.9, 0.9, (side * w) / 2 + 0.02, top + 0.55, 0));
    house.add(box(shared.glass, 0.12, 0.7, 0.7, (side * w) / 2 + 0.04, top + 0.55, 0, false));
  }

  // Garden: a stone path to the gate, and a low picket fence with a gap for it
  const gardenEnd = Math.hypot(home.house[0] - home.at[0], home.house[1] - home.at[1]) - 0.3;
  const path = box(shared.stone, 1.0, 0.05, gardenEnd - front, doorX * 0.4, 0.03, (front + gardenEnd) / 2, false);
  house.add(path);
  const pickets: THREE.BufferGeometry[] = [];
  const fenceZ = gardenEnd - 0.2;
  const half = w / 2 + 0.9;
  for (let x = -half; x <= half; x += 0.24) {
    if (Math.abs(x - doorX * 0.4) < 0.75) continue;
    pickets.push(new THREE.BoxGeometry(0.07, 0.62, 0.05).translate(x, 0.31, fenceZ));
  }
  for (const y of [0.18, 0.46]) {
    for (const [a, b] of [[-half, doorX * 0.4 - 0.75], [doorX * 0.4 + 0.75, half]] as const) pickets.push(new THREE.BoxGeometry(b - a, 0.05, 0.04).translate((a + b) / 2, y, fenceZ - 0.04));
  }
  for (const side of [-1, 1]) {
    for (let z = front + 0.3; z < fenceZ; z += 0.24) pickets.push(new THREE.BoxGeometry(0.05, 0.62, 0.07).translate(side * half, 0.31, z));
  }
  const fence = new THREE.Mesh(mergeGeometries(pickets), shared.trim);
  fence.castShadow = true;
  fence.receiveShadow = true;
  house.add(fence);

  house.position.set(home.house[0], 0, home.house[1]);
  house.rotation.y = home.facing;
  return house;
}

// ── The scene ────────────────────────────────────────────────

export function Scenery({ count }: { count: number }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const sky = useMemo(() => makeSky(true), []);
  const shared = useMemo(() => makeShared(), []);
  const places = useMemo(() => homes(Math.max(count, 1)), [count]);
  const radius = ringRadius(count);

  const houses = useMemo(() => {
    const group = new THREE.Group();
    places.forEach((home, i) => group.add(cottage(home, i, shared)));
    return group;
  }, [places, shared]);

  useEffect(() => {
    const envScene = new THREE.Scene();
    envScene.add(makeSky(false));
    const generator = new THREE.PMREMGenerator(gl);
    const { texture } = generator.fromScene(envScene, 0.02, 1, 600);
    generator.dispose();
    scene.environment = texture;
    scene.environmentIntensity = 0.65;
    scene.fog = new THREE.FogExp2('#f0d7b4', 0.0058);
    return () => {
      scene.environment = null;
      scene.fog = null;
      texture.dispose();
    };
  }, [gl, scene]);

  useFrame(({ camera }, delta) => {
    wind.value += Math.min(delta, 0.1);
    sky.position.copy(camera.position);
    const time = (sky.material as THREE.ShaderMaterial).uniforms.time;
    if (time) time.value = wind.value;
  });

  return (
    <>
      <primitive object={sky} />
      <Sun radius={radius} />
      <hemisphereLight args={['#c9d8f0', '#6b5636', 0.32]} />
      <Ground radius={radius} />
      <primitive object={houses} />
      <Pond count={count} />
      <Trees radius={radius} count={count} places={places} />
      <FairyLights />
      <Lamps radius={radius} places={places} />
      <Flowers places={places} />
      <Grass radius={radius} count={count} />
      <Fireflies radius={radius} />
    </>
  );
}

function Sun({ radius }: { radius: number }) {
  const light = useRef<THREE.DirectionalLight>(null);
  const size = radius + 12;
  useFrame(({ scene }) => {
    const sun = light.current;
    if (!sun) return;
    if (sun.target.parent !== scene) scene.add(sun.target);
    sun.target.position.set(0, 0, 0);
    sun.position.copy(SUN).multiplyScalar(80);
  });
  return (
    <directionalLight
      ref={light}
      color="#ffc98f"
      intensity={4.2}
      castShadow
      shadow-mapSize={[2048, 2048]}
      shadow-camera-left={-size}
      shadow-camera-right={size}
      shadow-camera-top={size}
      shadow-camera-bottom={-size}
      shadow-camera-near={20}
      shadow-camera-far={180}
      shadow-bias={-0.0003}
      shadow-normalBias={0.04}
      shadow-radius={3}
    />
  );
}

/** The green, the paths, and hills that roll away into the haze. */
function Ground({ radius }: { radius: number }) {
  const meshes = useMemo(() => {
    // Rings close together in the village, further apart out in the hills.
    const geometry = new THREE.RingGeometry(0.001, 1, 160, 120);
    geometry.rotateX(-Math.PI / 2);
    {
      const p = geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const [x, z] = [p.getX(i), p.getZ(i)];
        const t = Math.hypot(x, z);
        const r = t < 0.5 ? t * 2 * (radius + 14) : radius + 14 + Math.pow((t - 0.5) * 2, 1.6) * 200;
        const scale = t > 0 ? r / t : 0;
        p.setXYZ(i, x * scale, 0, z * scale);
      }
    }
    const position = geometry.attributes.position as THREE.BufferAttribute;
    const color: number[] = [];
    const tint = new THREE.Color();
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i);
      const z = position.getZ(i);
      const r = Math.hypot(x, z);
      const hills = (Math.sin(x * 0.045) * Math.cos(z * 0.05) + Math.sin(x * 0.11 + z * 0.07) * 0.4) * 6 + 4;
      const far = THREE.MathUtils.smoothstep(r, radius + 14, radius + 45);
      position.setY(i, hills * far);
      const n = Math.sin(x * 0.21 + z * 0.13) * 0.5 + Math.sin(x * 0.05 - z * 0.09) * 0.5;
      tint.setRGB(0.86 + n * 0.08, 0.98 + n * 0.05, 0.62 + n * 0.05);
      color.push(tint.r, tint.g, tint.b);
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    geometry.computeVertexNormals();
    const grass = photoMaterial('leafy_grass', '#b9d27a', [90, 90], { vertexColors: true, roughness: 1 });
    const ground = new THREE.Mesh(geometry, grass);
    ground.receiveShadow = true;

    // Paths of warm pale stone: around the tree, and a ring around the green
    const pavers = new THREE.MeshStandardMaterial({
      map: surface('concrete_tiles_02', 'diff', [1, 1]),
      normalMap: surface('concrete_tiles_02', 'nor', [1, 1]),
      color: '#ffe9c9',
      roughness: 0.95,
    });
    const flat = (geometry: THREE.BufferGeometry, tile: number) => {
      const p = geometry.attributes.position as THREE.BufferAttribute;
      const uv: number[] = [];
      for (let i = 0; i < p.count; i++) uv.push(p.getX(i) / tile, p.getZ(i) / tile);
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      return geometry;
    };
    const paths = new THREE.Group();
    const plaza = new THREE.Mesh(flat(new THREE.CircleGeometry(3.9, 64).rotateX(-Math.PI / 2).translate(TREE[0], 0.015, TREE[1] + 0.6), 1.8), pavers);
    const ring = new THREE.Mesh(flat(new THREE.RingGeometry(radius - 2.9, radius - 1.9, 160).rotateX(-Math.PI / 2).translate(0, 0.012, 0), 1.8), pavers);
    paths.add(plaza, ring);
    paths.traverse((node) => {
      node.receiveShadow = true;
    });
    return { ground, paths };
  }, [radius]);
  return (
    <>
      <primitive object={meshes.ground} />
      <primitive object={meshes.paths} />
    </>
  );
}

function Pond({ count }: { count: number }) {
  const { at, radius } = pond(count);
  const group = useMemo(() => {
    const result = new THREE.Group();
    const surfaceGeometry = new THREE.CircleGeometry(1, 64).rotateX(-Math.PI / 2);
    const p = surfaceGeometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const [x, z] = [p.getX(i), p.getZ(i)];
      const a = Math.atan2(-z, x);
      const r = radius * (1 + 0.12 * Math.sin(a * 3) + 0.06 * Math.cos(a * 5));
      p.setXYZ(i, x * r, 0, z * r * 0.78);
    }
    surfaceGeometry.computeVertexNormals();
    const water = new THREE.Mesh(
      surfaceGeometry,
      new THREE.MeshStandardMaterial({ color: '#5d93a0', roughness: 0.06, metalness: 0.35, envMapIntensity: 1.5 }),
    );
    water.position.y = 0.05;
    water.receiveShadow = true;
    result.add(water);
    // Stones along the edge
    const random = randomFrom(77);
    const stone = new THREE.MeshStandardMaterial({ color: '#b8ad9a', roughness: 0.9 });
    const rock = new THREE.DodecahedronGeometry(0.28, 0);
    const stones = new THREE.InstancedMesh(rock, stone, 46);
    const matrix = new THREE.Matrix4();
    for (let i = 0; i < 46; i++) {
      const a = (i / 46) * Math.PI * 2 + random() * 0.1;
      const r = radius * (1 + 0.12 * Math.sin(a * 3) + 0.06 * Math.cos(a * 5)) + 0.1;
      const size = 0.6 + random() * 0.9;
      matrix.compose(
        new THREE.Vector3(Math.cos(a) * r, 0.05, -Math.sin(a) * r * 0.78),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(random() * 3, random() * 3, random() * 3)),
        new THREE.Vector3(size, size * 0.55, size),
      );
      stones.setMatrixAt(i, matrix);
    }
    stones.castShadow = true;
    stones.receiveShadow = true;
    result.add(stones);
    result.position.set(at[0], 0, at[1]);
    return result;
  }, [at, radius]);
  return <primitive object={group} />;
}

interface Spot {
  kind: 'ash' | 'oak' | 'bush';
  at: [number, number, number];
  size: number;
  turn: number;
}

/** The old oak in the middle, trees between the gardens, and woods all around. */
function Trees({ radius, count, places }: { radius: number; count: number; places: Home[] }) {
  const spots = useMemo(() => {
    const random = randomFrom(9);
    const list: Spot[] = [{ kind: 'oak', at: [TREE[0], 0, TREE[1]], size: 1.55, turn: 0.6 }];
    // Between and behind the cottages
    const angles = places.map((h) => h.angle).sort((a, b) => a - b);
    for (let i = 0; i < angles.length - 1; i++) {
      const a = ((angles[i] ?? 0) + (angles[i + 1] ?? 0)) / 2;
      const r = radius + 4.5;
      list.push({ kind: random() < 0.5 ? 'ash' : 'oak', at: [Math.sin(a) * r, 0, -Math.cos(a) * r], size: 0.8 + random() * 0.3, turn: random() * 6 });
    }
    // The woods
    for (let i = 0; i < 100; i++) {
      const a = random() * Math.PI * 2;
      const r = radius + 14 + random() * 40;
      const x = Math.sin(a) * r;
      const z = -Math.cos(a) * r;
      // Leave the view over the pond open.
      if (z > radius * 0.6 && Math.abs(x) < radius * 1.2) continue;
      list.push({ kind: random() < 0.55 ? 'ash' : 'oak', at: [x, 0, z], size: 1 + random() * 0.6, turn: random() * 6 });
    }
    // Bushes in front of the fences, and by the pond
    for (const home of places) {
      for (const side of [-1, 1]) {
        const t = home.angle + side * 0.17;
        const r = radius + 1.1;
        list.push({ kind: 'bush', at: [Math.sin(t) * r, 0, -Math.cos(t) * r], size: 0.55 + random() * 0.2, turn: random() * 6 });
      }
    }
    const { at, radius: pondRadius } = pond(count);
    for (let i = 0; i < 6; i++) {
      const a = Math.PI * (0.15 + i * 0.14);
      list.push({ kind: 'bush', at: [at[0] + Math.cos(a) * (pondRadius + 1.4), 0, at[1] + Math.sin(a) * (pondRadius + 0.6)], size: 0.6 + random() * 0.3, turn: random() * 6 });
    }
    return list;
  }, [radius, count, places]);
  return (
    <>
      {(['ash', 'oak', 'bush'] as const).map((kind) => (
        <Plants key={kind} kind={kind} spots={spots.filter((s) => s.kind === kind)} />
      ))}
    </>
  );
}

function Plants({ kind, spots }: { kind: Spot['kind']; spots: Spot[] }) {
  const { scene } = useGLTF(`/world/${kind}.glb`);
  const group = useMemo(() => {
    const result = new THREE.Group();
    scene.updateMatrixWorld(true);
    scene.traverse((node) => {
      if (!(node instanceof THREE.Mesh) || spots.length === 0) return;
      const source = node as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
      const material = source.material.clone();
      const isLeaf = material.alphaTest > 0;
      const geometry = source.geometry.clone();
      if (isLeaf) roundNormals(geometry);
      material.envMapIntensity = isLeaf ? 0.9 : 0.6;
      if (isLeaf) {
        material.alphaToCoverage = true;
        material.color.multiply(new THREE.Color('#c9dc9a'));
        material.emissive.setRGB(0.1, 0.12, 0.02);
        material.emissiveMap = material.map;
        material.emissiveIntensity = kind === 'bush' ? 0.35 : 0.6;
        addWind(material, wind, kind === 'bush' ? 0.012 : 0.035);
      }
      const mesh = new THREE.InstancedMesh(geometry, material, spots.length);
      spots.forEach((p, i) => {
        const place = new THREE.Matrix4().compose(
          new THREE.Vector3(...p.at),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.turn),
          new THREE.Vector3().setScalar(p.size),
        );
        mesh.setMatrixAt(i, place.multiply(node.matrixWorld));
      });
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      result.add(mesh);
    });
    return result;
  }, [scene, kind, spots]);
  return <primitive object={group} />;
}

/** Warm points of light hanging in the oak, gently twinkling. */
function FairyLights() {
  const points = useMemo(() => {
    const random = randomFrom(5);
    const position: number[] = [];
    const phase: number[] = [];
    for (let i = 0; i < 150; i++) {
      const a = random() * Math.PI * 2;
      const r = 2.2 + random() * 3.8;
      const y = 3.6 + random() * 3.4 - (r / 6) * 1.2;
      position.push(TREE[0] + Math.cos(a) * r, y, TREE[1] + Math.sin(a) * r);
      phase.push(random() * 6.28);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('phase', new THREE.Float32BufferAttribute(phase, 1));
    return geometry;
  }, []);
  const uniforms = useMemo(() => ({ time: { value: 0 }, scale: { value: 1 } }), []);
  const size = useThree((s) => s.size.height);
  useFrame((_, delta) => {
    uniforms.time.value += delta;
    uniforms.scale.value = size / 900;
  });
  return (
    <points geometry={points} renderOrder={5}>
      <shaderMaterial
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        uniforms={uniforms}
        vertexShader={`
          uniform float time, scale; attribute float phase; varying float vGlow;
          void main() {
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vGlow = 0.65 + 0.35 * sin(time * 1.6 + phase * 3.0);
            gl_PointSize = 34.0 * scale / -mv.z * (0.8 + 0.4 * vGlow);
            gl_Position = projectionMatrix * mv;
          }`}
        fragmentShader={`
          varying float vGlow;
          void main() {
            float d = length(gl_PointCoord - 0.5);
            float core = smoothstep(0.12, 0.0, d);
            float halo = smoothstep(0.5, 0.0, d) * 0.35;
            gl_FragColor = vec4(vec3(1.0, 0.78, 0.45) * (core * 1.6 + halo) * vGlow, 1.0);
            #include <colorspace_fragment>
          }`}
      />
    </points>
  );
}

/** Old lamps on the path around the green. */
function Lamps({ radius, places }: { radius: number; places: Home[] }) {
  const group = useMemo(() => {
    const result = new THREE.Group();
    const iron = new THREE.MeshStandardMaterial({ color: '#26282b', roughness: 0.45, metalness: 0.7 });
    const glow = new THREE.MeshStandardMaterial({ color: '#fff3dc', emissive: '#ffc06a', emissiveIntensity: 3 });
    const angles = places.map((h) => h.angle).sort((a, b) => a - b);
    const spots = angles.length > 1 ? angles.slice(0, -1).map((a, i) => (a + (angles[i + 1] ?? a)) / 2) : [0.5, -0.5];
    for (const a of spots) {
      const r = radius - 1.2;
      const lamp = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 3, 10), iron);
      pole.position.y = 1.5;
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.13, 0.38, 6), glow);
      head.position.y = 3.15;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.22, 6), iron);
      cap.position.y = 3.45;
      for (const mesh of [pole, head, cap]) mesh.castShadow = true;
      lamp.add(pole, head, cap);
      lamp.position.set(Math.sin(a) * r, 0, -Math.cos(a) * r);
      result.add(lamp);
    }
    return result;
  }, [radius, places]);
  return <primitive object={group} />;
}

/** Little flowers in every garden: roses, lavender, daisies. */
function Flowers({ places }: { places: Home[] }) {
  const mesh = useMemo(() => {
    const random = randomFrom(21);
    const colors = ['#f2a7b5', '#f7d36b', '#ffffff', '#b59bd9', '#f08a6b', '#f4c2d7'];
    const spots: { at: Point; color: string }[] = [];
    for (const home of places) {
      const [dx, dz] = [Math.sin(home.angle), -Math.cos(home.angle)];
      const [tx, tz] = [-dz, dx];
      for (const side of [-1, 1]) {
        for (let k = 0; k < 60; k++) {
          const along = 1.2 + random() * 1.6;
          const across = side * (0.9 + random() * 1.9);
          const r = Math.hypot(home.house[0] - home.at[0], home.house[1] - home.at[1]);
          const base: Point = [home.house[0] - dx * (r - along), home.house[1] - dz * (r - along)];
          spots.push({ at: [base[0] + tx * across, base[1] + tz * across], color: colors[Math.floor(random() * colors.length)] ?? '#fff' });
        }
      }
    }
    const geometry = new THREE.SphereGeometry(0.045, 8, 6);
    const material = new THREE.MeshStandardMaterial({ roughness: 0.8 });
    const result = new THREE.InstancedMesh(geometry, material, spots.length);
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    spots.forEach((s, i) => {
      matrix.makeTranslation(s.at[0], 0.12 + random() * 0.22, s.at[1]);
      result.setMatrixAt(i, matrix);
      result.setColorAt(i, color.set(s.color));
    });
    result.castShadow = true;
    return result;
  }, [places]);
  return <primitive object={mesh} />;
}

/** Real blades of grass on the green, moving in the wind. */
function Grass({ radius, count }: { radius: number; count: number }) {
  const mesh = useMemo(() => {
    const random = randomFrom(404);
    const position: number[] = [];
    const normal: number[] = [];
    const color: number[] = [];
    for (let k = 0; k < 5; k++) {
      const angle = random() * Math.PI * 2;
      const [cx, cz] = [(random() - 0.5) * 0.12, (random() - 0.5) * 0.12];
      const [dx, dz] = [Math.cos(angle), Math.sin(angle)];
      const height = 0.08 + random() * 0.1;
      const bend = 0.03 + random() * 0.05;
      const w = 0.007;
      const at = (side: number, t: number): number[] => [cx + dx * w * side * (1 - t) - dz * bend * t * t, height * t, cz + dz * w * side * (1 - t) + dx * bend * t * t];
      for (const [a, b, c] of [
        [at(-1, 0), at(1, 0), at(1, 0.55)],
        [at(-1, 0), at(1, 0.55), at(-1, 0.55)],
        [at(-1, 0.55), at(1, 0.55), at(0, 1)],
      ] as const) {
        for (const p of [a, b, c]) {
          position.push(...p);
          normal.push(0, 1, 0);
          const t = (p[1] ?? 0) / height;
          color.push(0.08 + 0.14 * t, 0.14 + 0.2 * t, 0.03 + 0.05 * t);
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.85, envMapIntensity: 0.6 });
    addWind(material, wind, 0.14);

    const total = 16000;
    const result = new THREE.InstancedMesh(geometry, material, total);
    const matrix = new THREE.Matrix4();
    const tint = new THREE.Color();
    const pondAt = pond(count);
    let i = 0;
    while (i < total) {
      const a = random() * Math.PI * 2;
      const r = Math.sqrt(random()) * (radius + 9);
      const x = Math.sin(a) * r;
      const z = -Math.cos(a) * r;
      // Not on the paths or in the water
      const onRing = r > radius - 3.0 && r < radius - 1.8;
      const onPlaza = Math.hypot(x - TREE[0], z - TREE[1] - 0.6) < 4.0;
      const inPond = Math.hypot(x - pondAt.at[0], (z - pondAt.at[1]) / 0.78) < pondAt.radius * 1.05;
      if (onRing || onPlaza || inPond) continue;
      const size = 0.7 + random() * 0.9;
      matrix.makeRotationY(random() * Math.PI * 2).scale(new THREE.Vector3(size, size, size));
      matrix.setPosition(x, 0, z);
      result.setMatrixAt(i, matrix);
      result.setColorAt(i, tint.setRGB(0.85 + random() * 0.4, 0.9 + random() * 0.3, 0.6 + random() * 0.35));
      i++;
    }
    result.receiveShadow = true;
    result.frustumCulled = false;
    return result;
  }, [radius, count]);
  return <primitive object={mesh} />;
}

/** Drifting specks of light over the green as the evening comes. */
function Fireflies({ radius }: { radius: number }) {
  const geometry = useMemo(() => {
    const random = randomFrom(99);
    const position: number[] = [];
    const phase: number[] = [];
    for (let i = 0; i < 90; i++) {
      const a = random() * Math.PI * 2;
      const r = Math.sqrt(random()) * radius;
      position.push(Math.sin(a) * r, 0.4 + random() * 2.2, -Math.cos(a) * r);
      phase.push(random() * 100);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('phase', new THREE.Float32BufferAttribute(phase, 1));
    return g;
  }, [radius]);
  const uniforms = useMemo(() => ({ time: { value: 0 }, scale: { value: 1 } }), []);
  const size = useThree((s) => s.size.height);
  useFrame((_, delta) => {
    uniforms.time.value += delta;
    uniforms.scale.value = size / 900;
  });
  return (
    <points geometry={geometry} renderOrder={6}>
      <shaderMaterial
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        uniforms={uniforms}
        vertexShader={`
          uniform float time, scale; attribute float phase; varying float vGlow;
          void main() {
            vec3 p = position + vec3(sin(time * 0.3 + phase), sin(time * 0.5 + phase * 1.3) * 0.3, cos(time * 0.27 + phase * 0.7)) * 0.8;
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            vGlow = pow(0.5 + 0.5 * sin(time * 0.9 + phase), 3.0);
            gl_PointSize = 26.0 * scale / -mv.z;
            gl_Position = projectionMatrix * mv;
          }`}
        fragmentShader={`
          varying float vGlow;
          void main() {
            float d = length(gl_PointCoord - 0.5);
            gl_FragColor = vec4(vec3(1.0, 0.85, 0.5) * smoothstep(0.5, 0.0, d) * vGlow * 0.9, 1.0);
            #include <colorspace_fragment>
          }`}
      />
    </points>
  );
}

for (const kind of ['ash', 'oak', 'bush']) useGLTF.preload(`/world/${kind}.glb`);
