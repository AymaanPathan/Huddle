import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { addWind } from '../../street/looks.ts';
import { randomFrom } from '../../street/town.ts';
import { buildTown, makeMaterials, PALETTE, PLAZA, ROAD_IN, ROAD_OUT, townFor, treeSpots, WALK } from './layout';
import type { Town as TownLayout } from './layout';

// Everything that stays put, and the small things that keep the town alive: a soft afternoon sky,
// lawns, the ring road, the houses, trees in a breeze, clouds drifting over and cars going round.
// It is all plain colours and simple shapes, merged into few meshes, so it stays smooth on a laptop.

const SUN = new THREE.Vector3(-0.45, 0.62, 0.64).normalize();
const time = { value: 0 };

function makeSky(): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { sun: { value: SUN } },
    vertexShader: /* glsl */ `
      varying vec3 vDirection;
      void main() { vDirection = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }`,
    fragmentShader: /* glsl */ `
      uniform vec3 sun; varying vec3 vDirection;
      void main() {
        vec3 d = normalize(vDirection);
        float up = max(d.y, 0.0);
        vec3 horizon = vec3(0.96, 0.9, 0.82);
        vec3 zenith = vec3(0.48, 0.68, 0.9);
        vec3 color = mix(horizon, zenith, pow(smoothstep(0.0, 0.7, up), 0.7));
        float s = max(dot(d, sun), 0.0);
        color += vec3(1.0, 0.85, 0.6) * (0.25 * pow(s, 8.0) + 0.6 * pow(s, 200.0));
        if (d.y < 0.0) color = horizon;
        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return mesh;
}


/** Where the camera is, so buildings between it and the plaza can step aside. */
export const cut = { dir: { value: new THREE.Vector2(0, 1) }, center: { value: new THREE.Vector2() }, from: { value: 6 }, to: { value: 11 }, reach: { value: 26 } };

const CUT_UNIFORMS = /* glsl */ 'uniform vec2 cutDir, cutCenter; uniform float cutFrom, cutTo, cutReach;';
const CUT_FADE = /* glsl */ `
  float cutFade(vec2 at) {
    return smoothstep(cutFrom, cutTo, dot(at - cutCenter, cutDir)) * (1.0 - smoothstep(cutReach - 2.0, cutReach, length(at)));
  }`;

function withCut(material: THREE.Material, change: (shader: THREE.WebGLProgramParametersWithUniforms) => void, name: string): void {
  const before = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    Object.assign(shader.uniforms, { cutDir: cut.dir, cutCenter: cut.center, cutFrom: cut.from, cutTo: cut.to, cutReach: cut.reach });
    change(shader);
  };
  material.customProgramCacheKey = () => `${name} ${key()}`;
}

/**
 * Buildings on the camera's side of the plaza are cut off just above the floor, like a model
 * house with its roof lifted off, so their porches and the people on them are never hidden.
 * The cut slides up and down smoothly as the camera goes round.
 */
export function addCutaway(material: THREE.Material): void {
  material.side = THREE.DoubleSide;
  withCut(
    material,
    (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vCutWorld; varying float vCutDown;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvCutWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvCutDown = (modelMatrix * vec4(objectNormal, 0.0)).y;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vCutWorld; varying float vCutDown; ${CUT_UNIFORMS} ${CUT_FADE}`)
        // Undersides sit flat on floors and the ground: seen from inside, they would flicker.
        .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vCutWorld.y > mix(40.0, 0.95, cutFade(vCutWorld.xz)) || (!gl_FrontFacing && vCutDown < -0.5)) discard;')
        // Inside walls, seen through the cut, are evenly lit in their own colour.
        .replace('#include <opaque_fragment>', 'if (!gl_FrontFacing) outgoingLight = diffuseColor.rgb * 0.72;\n#include <opaque_fragment>');
    },
    'cut',
  );
}

/** The same cut for shadows, so a house with its roof lifted off doesn't shade its own floor. */
function cutDepth(): THREE.MeshDepthMaterial {
  const material = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.BackSide });
  withCut(
    material,
    (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vCutWorld;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvCutWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vCutWorld; ${CUT_UNIFORMS} ${CUT_FADE}`)
        .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vCutWorld.y > mix(40.0, 0.95, cutFade(vCutWorld.xz))) discard;');
    },
    'cut depth',
  );
  return material;
}

/** Trees on the camera's side shrink into the ground, and grow back as it moves on. */
export function addShrink(material: THREE.Material): void {
  withCut(
    material,
    (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${CUT_UNIFORMS} ${CUT_FADE}`)
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          #ifdef USE_INSTANCING
            transformed *= 1.0 - smoothstep(0.15, 0.85, cutFade(vec2(instanceMatrix[3].x, instanceMatrix[3].z)));
          #endif`,
        );
    },
    'shrink',
  );
}

const FOG = '#e9e6dc';

export function Town({ count }: { count: number }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const controls = useThree((s) => s.controls);
  const look = useMemo(() => new THREE.Vector3(), []);
  const sky = useMemo(() => makeSky(), []);
  const town = useMemo(() => townFor(count), [count]);
  const materials = useMemo(() => makeMaterials(), []);
  const built = useMemo(() => {
    const group = buildTown(town, materials);
    const depth = cutDepth();
    group.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      node.customDepthMaterial = depth;
      const material = node.material as THREE.Material;
      if (material.userData.cut) return;
      material.userData.cut = true;
      addCutaway(material);
    });
    return group;
  }, [town, materials]);
  useEffect(
    () => () => {
      built.traverse((node) => {
        if (node instanceof THREE.Mesh) (node.geometry as THREE.BufferGeometry).dispose();
      });
    },
    [built],
  );

  useEffect(() => {
    const envScene = new THREE.Scene();
    envScene.add(makeSky());
    const generator = new THREE.PMREMGenerator(gl);
    const { texture } = generator.fromScene(envScene, 0.04, 1, 800);
    generator.dispose();
    scene.environment = texture;
    scene.environmentIntensity = 0.55;
    scene.fog = new THREE.Fog(FOG, town.extent + 15, town.extent + 110);
    return () => {
      scene.environment = null;
      scene.fog = null;
      texture.dispose();
    };
  }, [gl, scene, town.extent]);

  useFrame(({ camera }, delta) => {
    time.value += Math.min(delta, 0.1);
    sky.position.copy(camera.position);
    // Measured from what the camera looks at: only what stands between them is cut away.
    const target = controls && 'getTarget' in controls ? (controls as unknown as { getTarget: (v: THREE.Vector3) => THREE.Vector3 }).getTarget(look) : look.set(0, 0, 0);
    cut.center.value.set(target.x, target.z);
    const dir = cut.dir.value.set(camera.position.x - target.x, camera.position.z - target.z);
    const away = dir.length();
    if (away > 0.5) dir.divideScalar(away);
    cut.from.value = Math.min(town.radius * 0.2, away * 0.25);
    cut.to.value = cut.from.value * 2 + 0.5;
    cut.reach.value = town.radius + 8;
  });

  return (
    <>
      <primitive object={sky} />
      <Sun extent={town.extent} />
      <hemisphereLight args={['#dfeaff', '#8a9a62', 0.9]} />
      <Ground town={town} />
      <primitive object={built} />
      <Hub />
      <Trees town={town} />
      <Lamps />
      <Traffic town={town} />
      <Clouds extent={town.extent} />
    </>
  );
}

function Sun({ extent }: { extent: number }) {
  const light = useRef<THREE.DirectionalLight>(null);
  useFrame(({ scene }) => {
    const sun = light.current;
    if (!sun) return;
    if (sun.target.parent !== scene) scene.add(sun.target);
    sun.position.copy(SUN).multiplyScalar(90);
  });
  return (
    <directionalLight
      ref={light}
      color="#fff1dc"
      intensity={2.6}
      castShadow
      shadow-mapSize={[2048, 2048]}
      shadow-camera-left={-extent}
      shadow-camera-right={extent}
      shadow-camera-top={extent}
      shadow-camera-bottom={-extent}
      shadow-camera-near={20}
      shadow-camera-far={200}
      shadow-bias={-0.0004}
      shadow-normalBias={0.03}
      shadow-radius={4}
    />
  );
}

/** A flat ring on the ground. */
const ring = (inner: number, outer: number, y: number, color: string, segments = 128): THREE.Mesh => {
  const mesh = new THREE.Mesh(new THREE.RingGeometry(inner, outer, segments).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color, roughness: 0.92 }));
  mesh.position.y = y;
  mesh.receiveShadow = true;
  return mesh;
};

/** Lawns with soft patches of colour, the plaza, the inner and outer roads with their pavements. */
function Ground({ town }: { town: TownLayout }) {
  const group = useMemo(() => {
    const g = new THREE.Group();
    const size = town.extent + 140;
    const lawn = new THREE.CircleGeometry(size, 160, 0, Math.PI * 2);
    lawn.rotateX(-Math.PI / 2);
    // Patches of lighter and deeper green, baked into the vertices.
    const random = randomFrom(5);
    const offsets = Array.from({ length: 6 }, () => [random() * 10, random() * 10]);
    const colors: number[] = [];
    const a = new THREE.Color(PALETTE.grass);
    const b = new THREE.Color(PALETTE.grassDeep);
    const c = new THREE.Color();
    const position = lawn.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i);
      const z = position.getZ(i);
      let n = 0;
      for (const [ox, oz] of offsets) n += Math.sin(x * 0.05 + (ox ?? 0)) * Math.cos(z * 0.06 + (oz ?? 0));
      c.copy(a).lerp(b, THREE.MathUtils.clamp(0.5 + n * 0.18, 0, 1));
      colors.push(c.r, c.g, c.b);
    }
    lawn.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    // More rings near the middle, so the patches have vertices to sit on.
    const ground = new THREE.Mesh(lawn, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
    ground.receiveShadow = true;
    g.add(ground);

    const plaza = new THREE.Mesh(new THREE.CircleGeometry(PLAZA, 96).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: PALETTE.plaza, roughness: 0.85 }));
    plaza.position.y = 0.03;
    plaza.receiveShadow = true;
    g.add(plaza, ring(PLAZA, PLAZA + 0.3, 0.035, PALETTE.plazaEdge, 96), ring(PLAZA + 0.3, ROAD_IN, 0.025, PALETTE.pavement));
    g.add(ring(ROAD_IN, ROAD_OUT, 0.02, PALETTE.road), ring(ROAD_OUT, WALK + 0.75, 0.03, PALETTE.pavement));
    g.add(ring(town.outer - 1.6, town.outer + 1.6, 0.02, PALETTE.road, 192), ring(town.outer + 1.6, town.outer + 2.2, 0.03, PALETTE.pavement, 192));
    g.add(ring(town.outer - 2.2, town.outer - 1.6, 0.03, PALETTE.pavement, 192));

    // Dashes down the middle of both roads, and zebra crossings to the plaza.
    const dash = new THREE.PlaneGeometry(0.14, 0.9).rotateX(-Math.PI / 2);
    const paint = new THREE.MeshStandardMaterial({ color: PALETTE.line, roughness: 0.7 });
    const marks: THREE.Matrix4[] = [];
    const mid = (ROAD_IN + ROAD_OUT) / 2;
    for (const [r, every] of [[mid, 1.9], [town.outer, 2.2]] as const) {
      const n = Math.floor((Math.PI * 2 * r) / every);
      for (let i = 0; i < n; i++) {
        const t = (i / n) * Math.PI * 2;
        if (r === mid && Math.abs(Math.sin(2 * t)) < 0.12) continue;
        marks.push(new THREE.Matrix4().makeRotationY(t + Math.PI / 2).setPosition(Math.sin(t) * r, 0.04, Math.cos(t) * r));
      }
    }
    for (const t of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
      for (let k = -3; k <= 3; k++) {
        const side = new THREE.Vector3(Math.cos(t), 0, -Math.sin(t)).multiplyScalar(k * 0.5);
        const m = new THREE.Matrix4().makeRotationY(t).scale(new THREE.Vector3(2.4, 1, 3)).setPosition(Math.sin(t) * mid + side.x, 0.04, Math.cos(t) * mid + side.z);
        marks.push(m);
      }
    }
    const lines = new THREE.InstancedMesh(dash, paint, marks.length);
    marks.forEach((m, i) => {
      lines.setMatrixAt(i, m);
    });
    lines.receiveShadow = true;
    g.add(lines);

    // Low hills far away
    const hill = new THREE.MeshStandardMaterial({ color: '#93b46a', roughness: 1 });
    const hills = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), hill, 14);
    for (let i = 0; i < 14; i++) {
      const t = (i / 14) * Math.PI * 2 + random() * 0.3;
      const r = town.extent + 60 + random() * 40;
      const w = 22 + random() * 26;
      hills.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(Math.sin(t) * r, -1, Math.cos(t) * r), new THREE.Quaternion(), new THREE.Vector3(w, 6 + random() * 9, w * 0.8)));
    }
    g.add(hills);
    return g;
  }, [town]);
  return <primitive object={group} />;
}

/** Huddle's place: a round stone step in the middle of the plaza, planters, and a ring of light. */
function Hub() {
  const halo = useRef<THREE.Mesh>(null);
  const group = useMemo(() => {
    const g = new THREE.Group();
    const stone = new THREE.MeshStandardMaterial({ color: '#efe4d0', roughness: 0.7 });
    const step = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 2.0, 0.24, 64), stone);
    step.position.y = 0.12;
    step.receiveShadow = true;
    step.castShadow = true;
    const inlay = new THREE.Mesh(new THREE.RingGeometry(1.45, 1.6, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#f08a4b', emissive: '#f08a4b', emissiveIntensity: 0.6 }));
    inlay.position.y = 0.245;
    g.add(step, inlay);
    const pot = new THREE.MeshStandardMaterial({ color: '#d7c4a6', roughness: 0.8 });
    const bush = new THREE.MeshStandardMaterial({ color: '#6f9e4a', roughness: 1 });
    for (let i = 0; i < 8; i++) {
      const t = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const x = Math.sin(t) * (PLAZA - 0.9);
      const z = Math.cos(t) * (PLAZA - 0.9);
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.42, 0.5, 16), pot);
      p.position.set(x, 0.25, z);
      const b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 1), bush);
      b.position.set(x, 0.75, z);
      for (const m of [p, b]) {
        m.castShadow = true;
        m.receiveShadow = true;
      }
      g.add(p, b);
    }
    return g;
  }, []);
  useFrame(() => {
    const mesh = halo.current;
    if (!mesh) return;
    mesh.rotation.z = time.value * 0.2;
    mesh.position.y = 2.65 + Math.sin(time.value * 0.9) * 0.05;
  });
  return (
    <>
      <primitive object={group} />
      <mesh ref={halo} position={[0, 2.65, 0]} rotation-x={-Math.PI / 2}>
        <torusGeometry args={[0.85, 0.03, 10, 80]} />
        <meshStandardMaterial color="#ffd2a8" emissive="#ff9a4d" emissiveIntensity={3} toneMapped={false} />
      </mesh>
    </>
  );
}

/** Two kinds of tree, round and tall, each one instanced mesh for the leaves and one for the trunks. */
function Trees({ town }: { town: TownLayout }) {
  const group = useMemo(() => {
    const spots = treeSpots(town, randomFrom(17));
    const g = new THREE.Group();
    const trunk = new THREE.MeshStandardMaterial({ color: '#8a6446', roughness: 0.9 });
    addShrink(trunk);
    const leaves = [new THREE.MeshStandardMaterial({ color: '#79a84a', roughness: 0.95, flatShading: true }), new THREE.MeshStandardMaterial({ color: '#5f8f45', roughness: 0.95, flatShading: true })];
    for (const m of leaves) {
      addWind(m, time, 0.035);
      addShrink(m);
    }
    const shapes = [
      mergeCanopy([new THREE.IcosahedronGeometry(1.35, 1).translate(0, 2.8, 0), new THREE.IcosahedronGeometry(0.95, 1).translate(0.6, 3.5, 0.2), new THREE.IcosahedronGeometry(0.85, 1).translate(-0.55, 3.3, -0.3)]),
      mergeCanopy([new THREE.ConeGeometry(1.25, 2.4, 8).translate(0, 2.6, 0), new THREE.ConeGeometry(0.95, 2.0, 8).translate(0, 3.7, 0)]),
    ];
    const stems = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14, 0.2, 2, 7).translate(0, 1, 0), trunk, spots.length);
    const color = new THREE.Color();
    const random = randomFrom(3);
    for (const kind of [0, 1] as const) {
      const list = spots.filter((s) => s.kind === kind);
      const mesh = new THREE.InstancedMesh(shapes[kind] ?? new THREE.BufferGeometry(), leaves[kind] ?? trunk, list.length);
      list.forEach((s, i) => {
        mesh.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(s.at[0], 0, s.at[1]), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), random() * 6), new THREE.Vector3().setScalar(s.size)));
        const v = 0.82 + random() * 0.3;
        mesh.setColorAt(i, color.setRGB(v * (0.92 + random() * 0.12), v, v * 0.9));
      });
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      g.add(mesh);
    }
    spots.forEach((s, i) => {
      stems.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(s.at[0], 0, s.at[1]), new THREE.Quaternion(), new THREE.Vector3().setScalar(s.size)));
    });
    stems.castShadow = true;
    g.add(stems);
    return g;
  }, [town]);
  return <primitive object={group} />;
}

function mergeCanopy(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = new THREE.BufferGeometry();
  const positions: number[] = [];
  const normals: number[] = [];
  for (const part of parts) {
    const g = part.index ? part.toNonIndexed() : part;
    positions.push(...(g.getAttribute('position').array as Float32Array));
    normals.push(...(g.getAttribute('normal').array as Float32Array));
  }
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return merged;
}

/** Street lamps round the pavement. */
function Lamps() {
  const group = useMemo(() => {
    const n = 12;
    const g = new THREE.Group();
    const posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.07, 3, 8).translate(0, 1.5, 0), new THREE.MeshStandardMaterial({ color: '#3b3f44', roughness: 0.5, metalness: 0.4 }), n);
    const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.2, 14, 10).translate(0, 3.1, 0), new THREE.MeshStandardMaterial({ color: '#fff7e6', emissive: '#ffd08a', emissiveIntensity: 1.2 }), n);
    for (let i = 0; i < n; i++) {
      const t = ((i + 0.5) / n) * Math.PI * 2;
      const m = new THREE.Matrix4().makeTranslation(Math.sin(t) * (ROAD_OUT + 0.35), 0, Math.cos(t) * (ROAD_OUT + 0.35));
      posts.setMatrixAt(i, m);
      heads.setMatrixAt(i, m);
    }
    posts.castShadow = true;
    g.add(posts, heads);
    return g;
  }, []);
  return <primitive object={group} />;
}

const CAR_COLORS = ['#e76f51', '#2a9d8f', '#f4f1de', '#e9c46a', '#457b9d', '#9b5de5', '#f28482', '#3d405b', '#81b29a'];

interface Car {
  radius: number;
  /** Radians per second; the sign is the direction. */
  speed: number;
  at: number;
}

/** A few cars going round: on the outer road both ways, and slowly round the plaza. */
function Traffic({ town }: { town: TownLayout }) {
  const cars = useMemo<Car[]>(() => {
    const random = randomFrom(31);
    const list: Car[] = [];
    for (let i = 0; i < 7; i++) {
      const out = i % 2 === 0;
      const radius = town.outer + (out ? 0.8 : -0.8);
      list.push({ radius, speed: ((out ? 1 : -1) * (3.2 + random() * 1.6)) / radius, at: random() * Math.PI * 2 });
    }
    const mid = (ROAD_IN + ROAD_OUT) / 2;
    for (let i = 0; i < 3; i++) list.push({ radius: mid + 0.75, speed: 2 / (mid + 0.75), at: (i / 3) * Math.PI * 2 + 0.4 });
    return list;
  }, [town.outer]);

  const meshes = useMemo(() => {
    const body = new THREE.InstancedMesh(roundedBox(1.9, 0.6, 0.95), new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.1 }), cars.length);
    const cabin = new THREE.InstancedMesh(roundedBox(1.05, 0.5, 0.85).translate(-0.1, 0.5, 0), new THREE.MeshStandardMaterial({ color: '#cfe3ec', roughness: 0.15, metalness: 0.3 }), cars.length);
    const wheel = new THREE.CylinderGeometry(0.2, 0.2, 1.0, 12).rotateX(Math.PI / 2);
    const wheels = new THREE.InstancedMesh(mergeCanopy([wheel.clone().translate(0.6, -0.25, 0), wheel.clone().translate(-0.6, -0.25, 0)]), new THREE.MeshStandardMaterial({ color: '#222', roughness: 0.8 }), cars.length);
    cars.forEach((_, i) => {
      body.setColorAt(i, new THREE.Color(CAR_COLORS[i % CAR_COLORS.length]));
    });
    for (const m of [body, cabin, wheels]) {
      m.castShadow = true;
      m.frustumCulled = false;
    }
    return { body, cabin, wheels };
  }, [cars]);

  const matrix = useMemo(() => new THREE.Matrix4(), []);
  useFrame((_, delta) => {
    const step = Math.min(delta, 0.1);
    cars.forEach((car, i) => {
      car.at += car.speed * step;
      const x = Math.sin(car.at) * car.radius;
      const z = Math.cos(car.at) * car.radius;
      // Facing along the road, in the direction it drives.
      matrix.makeRotationY(car.at + (car.speed > 0 ? 0 : Math.PI)).setPosition(x, 0.47, z);
      meshes.body.setMatrixAt(i, matrix);
      meshes.cabin.setMatrixAt(i, matrix);
      meshes.wheels.setMatrixAt(i, matrix);
    });
    for (const m of [meshes.body, meshes.cabin, meshes.wheels]) m.instanceMatrix.needsUpdate = true;
  });
  return (
    <>
      <primitive object={meshes.body} />
      <primitive object={meshes.cabin} />
      <primitive object={meshes.wheels} />
    </>
  );
}

/** A box along x (the way a car drives) with softened edges. */
function roundedBox(length: number, height: number, width: number): THREE.BufferGeometry {
  const g = new THREE.CapsuleGeometry(height / 2, length - height, 4, 12).rotateZ(Math.PI / 2);
  g.scale(1, 1, width / height);
  return g;
}

/** Soft clouds drifting slowly over the town. */
function Clouds({ extent }: { extent: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const mesh = useMemo(() => {
    const random = randomFrom(77);
    const puffs: THREE.Matrix4[] = [];
    for (let c = 0; c < 9; c++) {
      const t = random() * Math.PI * 2;
      // Far out round the edge, so they are never between the camera and the town.
      const r = extent * (2.6 + random() * 1.6);
      const cx = Math.sin(t) * r;
      const cz = Math.cos(t) * r;
      const y = 34 + random() * 16;
      for (let k = 0; k < 5; k++) {
        const s = 4 + random() * 4;
        puffs.push(new THREE.Matrix4().compose(new THREE.Vector3(cx + (k - 2) * 4.5, y + random() * 1.2, cz + (random() - 0.5) * 3), new THREE.Quaternion(), new THREE.Vector3(s, s * 0.62, s)));
      }
    }
    const m = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, emissive: '#ffffff', emissiveIntensity: 0.35, fog: false }), puffs.length);
    puffs.forEach((p, i) => {
      m.setMatrixAt(i, p);
    });
    m.frustumCulled = false;
    return m;
  }, [extent]);
  useFrame(() => {
    if (ref.current) ref.current.rotation.y = time.value * 0.006;
  });
  return <primitive ref={ref} object={mesh} />;
}
