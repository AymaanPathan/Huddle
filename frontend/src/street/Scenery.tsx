import { useGLTF } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { SUN_LIGHT } from './light.ts';
import { addWind, makeMaterials, makeSky, skyLight } from './looks.ts';
import { buildTown, PLANTS, randomFrom, SUN } from './town.ts';
import type { Plant } from './town.ts';

// Everything that stands still. The whole street is drawn in about twenty calls.

const wind = { value: 0 };

export function Scenery() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const sky = useMemo(() => makeSky(true), []);

  const street = useMemo(() => {
    const materials = makeMaterials(Math.min(8, gl.capabilities.getMaxAnisotropy()));
    const group = new THREE.Group();
    for (const part of buildTown().parts) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(part.position, 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(part.normal, 3));
      geometry.setAttribute('uv', new THREE.BufferAttribute(part.uv, 2));
      geometry.setAttribute('uv1', new THREE.BufferAttribute(part.uv1, 2));
      geometry.setAttribute('color', new THREE.BufferAttribute(part.color, 3));
      geometry.setIndex(new THREE.BufferAttribute(part.index, 1));
      const mesh = new THREE.Mesh(geometry, materials[part.mat]);
      mesh.castShadow = part.mat !== 'clear' && part.mat !== 'line';
      mesh.receiveShadow = part.mat !== 'clear';
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
    return group;
  }, [gl]);

  useEffect(() => {
    const light = skyLight(gl);
    scene.environment = light;
    scene.environmentIntensity = 1.1;
    scene.fog = new THREE.FogExp2('#c6ced4', 0.0062);
    return () => {
      scene.environment = null;
      scene.fog = null;
      light.dispose();
    };
  }, [gl, scene]);

  useFrame(({ camera }, delta) => {
    wind.value += Math.min(delta, 0.1);
    sky.position.copy(camera.position);
    const material = sky.material as THREE.ShaderMaterial;
    const time = material.uniforms.time;
    if (time) time.value = wind.value;
  });

  return (
    <>
      <primitive object={sky} />
      <primitive object={street} />
      <Sun />
      {(['ash', 'oak', 'bush'] as const).map((kind) => (
        <Plants key={kind} kind={kind} />
      ))}
      <Grass />
    </>
  );
}

/** The sun's shadows follow the camera, so they stay sharp where you look. */
function Sun() {
  const light = useRef<THREE.DirectionalLight>(null);
  const controls = useThree((s) => s.controls) as { getTarget?: (out: THREE.Vector3) => THREE.Vector3 } | null;
  const direction = useMemo(() => new THREE.Vector3(...SUN), []);
  const look = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ scene }) => {
    const sun = light.current;
    if (!sun) return;
    if (sun.target.parent !== scene) scene.add(sun.target);
    controls?.getTarget?.(look);
    // Move in whole steps, otherwise the edges of shadows shimmer.
    const x = Math.round(look.x / 4) * 4;
    const z = Math.min(2, Math.max(-6, Math.round(look.z / 4) * 4));
    sun.target.position.set(x, 0, z);
    sun.position.copy(direction).multiplyScalar(60).add(sun.target.position);
    sun.target.updateMatrixWorld();
  });

  const size = 27;
  return (
    <directionalLight
      ref={light}
      color={new THREE.Color(...SUN_LIGHT).multiplyScalar(1 / SUN_LIGHT[0])}
      intensity={SUN_LIGHT[0]}
      castShadow
      shadow-mapSize={[4096, 4096]}
      shadow-camera-left={-size}
      shadow-camera-right={size}
      shadow-camera-top={size}
      shadow-camera-bottom={-size}
      shadow-camera-near={5}
      shadow-camera-far={130}
      shadow-bias={-0.0004}
      shadow-normalBias={0.03}
      shadow-radius={2.2}
    />
  );
}

function Plants({ kind }: { kind: Plant['kind'] }) {
  const { scene } = useGLTF(`/world/${kind}.glb`);
  const group = useMemo(() => {
    const spots = PLANTS.filter((p) => p.kind === kind);
    const result = new THREE.Group();
    scene.updateMatrixWorld(true);
    scene.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      const source = node as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
      const material = source.material.clone();
      const isLeaf = material.alphaTest > 0;
      const geometry = source.geometry.clone();
      // Leaves are lit as one round crown instead of a thousand flat cards.
      if (isLeaf) roundNormals(geometry);
      material.envMapIntensity = isLeaf ? 0.8 : 0.6;
      if (isLeaf) {
        material.alphaToCoverage = true;
        material.emissive.setRGB(0.1, 0.13, 0.03);
        material.emissiveMap = material.map;
        material.emissiveIntensity = kind === 'bush' ? 0.5 : 1.2;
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
  }, [scene, kind]);
  return <primitive object={group} />;
}

function roundNormals(geometry: THREE.BufferGeometry): void {
  geometry.computeBoundingBox();
  const center = geometry.boundingBox?.getCenter(new THREE.Vector3()) ?? new THREE.Vector3();
  const position = geometry.getAttribute('position');
  const normals = new Float32Array(position.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) v.fromBufferAttribute(position, i).sub(center).normalize().toArray(normals, i * 3);
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
}

/** Real blades of grass near the square and in Dad's garden. */
function Grass() {
  const mesh = useMemo(() => {
    const random = randomFrom(404);
    // One tuft: five bent blades.
    const position: number[] = [];
    const normal: number[] = [];
    const color: number[] = [];
    for (let k = 0; k < 5; k++) {
      const angle = random() * Math.PI * 2;
      const [cx, cz] = [(random() - 0.5) * 0.12, (random() - 0.5) * 0.12];
      const [dx, dz] = [Math.cos(angle), Math.sin(angle)];
      const height = 0.07 + random() * 0.08;
      const bend = 0.03 + random() * 0.05;
      const w = 0.006;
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
          color.push(0.05 + 0.1 * t, 0.11 + 0.17 * t, 0.025 + 0.035 * t);
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.85, envMapIntensity: 0.55 });
    addWind(material, wind, 0.14);

    const areas: [number, number, number, number, number, number][] = [
      [-24, 6, -6.3, 14, 0.1, 8500],
      [6.3, 6, 24, 14, 0.1, 8500],
      [-6, 13.3, 6, 17, 0.1, 2600],
      [13, -12, 17.3, -6.7, 0.15, 1500],
      [19.7, -9, 25.8, -6.7, 0.15, 1100],
      [22.2, -12, 25.8, -9, 0.15, 700],
    ];
    const total = areas.reduce((s, a) => s + a[5], 0);
    const result = new THREE.InstancedMesh(geometry, material, total);
    const matrix = new THREE.Matrix4();
    const tint = new THREE.Color();
    let i = 0;
    for (const [x0, z0, x1, z1, y, count] of areas) {
      for (let k = 0; k < count; k++, i++) {
        const size = 0.7 + random() * 0.8;
        matrix.makeRotationY(random() * Math.PI * 2).scale(new THREE.Vector3(size, size, size));
        matrix.setPosition(x0 + random() * (x1 - x0), y, z0 + random() * (z1 - z0));
        result.setMatrixAt(i, matrix);
        result.setColorAt(i, tint.setRGB(0.75 + random() * 0.45, 0.85 + random() * 0.35, 0.65 + random() * 0.45));
      }
    }
    result.receiveShadow = true;
    result.frustumCulled = false;
    return result;
  }, []);
  return <primitive object={mesh} />;
}

for (const kind of ['ash', 'oak', 'bush']) useGLTF.preload(`/world/${kind}.glb`);
