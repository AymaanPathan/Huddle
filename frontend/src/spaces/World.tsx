import { OrbitControls, useGLTF } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Check, Clock, MessageSquare, TriangleAlert } from 'lucide-react';
import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { ComponentRef, ReactNode, RefObject } from 'react';
import * as THREE from 'three';
import { Avatar, hueOf } from '../ui/bits';
import { askedOf, moodOf, sortTasks } from './data';
import type { MemberView, Mood, SpaceView } from './data';
import { makeSurfaces, placeHomes, placePlants, shapes } from './home';
import type { Plant, Spot, Surfaces } from './home';
import { roundNormals } from '../street/leaves';

interface Props {
  view: SpaceView;
  chosen: string | null;
  onPerson: (id: string) => void;
}

/**
 * One home per person, around Huddle. Nothing here is guessed:
 * a foundation is someone who hasn't joined, lit windows mean they can be asked now,
 * a dashed line waits for an answer, a green line is a yes, and a red line is late.
 * It draws a frame only when something changes.
 */
export default function World(props: Props) {
  const { view, chosen, onPerson } = props;
  const people = view.members.filter((m) => m.status !== 'declined');
  const labels = useRef<HTMLDivElement>(null);
  const compact = people.length > 9;
  const flat = <FlatWorld {...props} people={people} />;
  return (
    <Fallback flat={flat}>
      <Canvas frameloop="demand" shadows="percentage" dpr={[1, 1.75]} camera={{ fov: 30, near: 1, far: 260, position: [0, 30, 46] }} fallback={flat}>
        <Scene {...props} people={people} labels={labels} />
      </Canvas>
      <div className="world-labels" ref={labels}>
        <MiddleLabel view={view} />
        {people.map((m) => (
          <PersonLabel key={m.id} view={view} member={m} chosen={chosen === m.id} compact={compact} onPerson={onPerson} />
        ))}
      </div>
    </Fallback>
  );
}

const ICONS: Partial<Record<Mood, ReactNode>> = {
  asking: <MessageSquare size={12} />,
  doing: <Check size={12} />,
  late: <TriangleAlert size={12} />,
  away: <Clock size={12} />,
};

function PersonLabel({ view, member, chosen, compact, onPerson }: Omit<Props, 'chosen'> & { member: MemberView; chosen: boolean; compact: boolean }) {
  const { mood, line, tasks } = moodOf(view, member);
  const shown = compact ? [] : tasks.slice(0, 2);
  return (
    <div className="world-label">
      <button
        type="button"
        className={`world-person mood-${mood}${chosen ? ' chosen' : ''}${compact ? ' compact' : ''}`}
        title={compact ? line : undefined}
        onClick={() => {
          onPerson(member.id);
        }}
      >
        <span className="world-name">
          <Avatar name={member.name} size={22} />
          {member.id === view.me ? 'You' : member.name}
          {ICONS[mood]}
        </span>
        {!compact && shown.length === 0 && <small>{line}</small>}
        {shown.map((t) => (
          <span key={t.id} className={`world-task is-${t.late ? 'late' : t.status}`}>
            {t.title}
          </span>
        ))}
        {tasks.length > shown.length && !compact && <small>and {tasks.length - shown.length} more</small>}
      </button>
    </div>
  );
}

function MiddleLabel({ view }: { view: SpaceView }) {
  const { drafts, mine, moving, done } = sortTasks(view);
  const needs = drafts.length + mine.length;
  const asking = moving.filter((t) => t.status === 'asking').length;
  const line =
    needs > 0
      ? `${needs} ${needs === 1 ? 'thing needs' : 'things need'} you`
      : asking > 0
        ? `Waiting for ${asking} ${asking === 1 ? 'answer' : 'answers'}`
        : moving.length > 0
          ? `${moving.length} under way`
          : 'All quiet';
  return (
    <div className="world-label">
      <div className={needs > 0 ? 'world-huddle needs' : 'world-huddle'}>
        <strong>{line}</strong>
        {done.length > 0 && <small>{done.length} done since yesterday</small>}
      </div>
    </div>
  );
}

/** Keeps each label above its home. The labels are normal page elements; only their place comes from the 3D world. */
function PlaceLabels({ labels, people, spots }: { labels: RefObject<HTMLDivElement | null>; people: MemberView[]; spots: Spot[] }) {
  const at = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera, size }) => {
    const elements = labels.current?.children;
    if (!elements) return;
    for (let i = 0; i < elements.length; i++) {
      const element = elements[i];
      const spot = spots[i - 1];
      if (!(element instanceof HTMLElement)) continue;
      if (i === 0) at.set(0, 3.1, 0);
      else if (spot) at.set(spot.x, people[i - 1]?.status === 'joined' ? 5.2 : 1, spot.z);
      const distance = at.distanceTo(camera.position);
      at.project(camera);
      element.style.transform = `translate(${(((at.x + 1) / 2) * size.width).toFixed(1)}px, ${(((1 - at.y) / 2) * size.height).toFixed(1)}px) translate(-50%, -100%)`;
      // Closer homes cover the ones behind.
      element.style.zIndex = i === 0 ? '999' : String(Math.round(900 - distance));
      element.style.visibility = 'visible';
    }
  });
  return null;
}

function Scene({ view, chosen, onPerson, people, labels }: Props & { people: MemberView[]; labels: RefObject<HTMLDivElement | null> }) {
  const invalidate = useThree((s) => s.invalidate);
  const gl = useThree((s) => s.gl);
  const surfaces = useMemo(
    () =>
      makeSurfaces(() => {
        invalidate();
      }),
    [invalidate],
  );
  const spots = useMemo(() => placeHomes(people.length), [people.length]);
  const reach = (spots.at(-1)?.radius ?? 11) + 4;
  const built = people.map((p) => p.status).join();

  // The sun stands still, so shadows are only drawn again when a home is built.
  useLayoutEffect(() => {
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
    invalidate();
  }, [gl, invalidate, built, spots]);

  return (
    <>
      <hemisphereLight args={['#f3f7ff', '#cbbf9f', 2.1]} />
      <directionalLight
        position={[-reach * 0.9, reach * 1.35, reach * 1.35]}
        intensity={3.1}
        color="#fff1dc"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-reach - 4}
        shadow-camera-right={reach + 4}
        shadow-camera-top={reach + 4}
        shadow-camera-bottom={-reach - 4}
        shadow-camera-far={reach * 5}
        shadow-normalBias={0.06}
        shadow-radius={3}
      />
      <Ground surfaces={surfaces} reach={reach} />
      <Middle surfaces={surfaces} />
      {people.map((member, i) => {
        const spot = spots[i];
        return (
          spot && (
            <Home
              key={member.id}
              view={view}
              member={member}
              spot={spot}
              surfaces={surfaces}
              chosen={chosen === member.id}
              onPerson={onPerson}
            />
          )
        );
      })}
      <Suspense fallback={null}>
        <Plants spots={spots} />
      </Suspense>
      <Parcels view={view} people={people} spots={spots} surfaces={surfaces} />
      <Camera reach={reach} spots={spots} />
      <PlaceLabels labels={labels} people={people} spots={spots} />
    </>
  );
}

const LOOK_FROM = new THREE.Vector3(0, 0.8, 1).normalize();

/** Fits every home and its label in the picture, until someone turns it themselves. */
function Camera({ reach, spots }: { reach: number; spots: Spot[] }) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const moved = useRef(false);
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);

  useLayoutEffect(() => {
    if (moved.current || !(camera instanceof THREE.PerspectiveCamera)) return;
    camera.aspect = size.width / size.height;
    camera.updateProjectionMatrix();
    const corners = [...spots, { x: 0, z: 4 }].flatMap(({ x, z }) =>
      [-3.6, 3.6].flatMap((dx) => [new THREE.Vector3(x + dx, 0, z + 2.5), new THREE.Vector3(x + dx, 7.4, z)]),
    );
    const target = new THREE.Vector3(0, 0.5, -2);
    const seen = new THREE.Vector3();
    let distance = reach * 4;
    // Each round measures what the camera sees, then moves closer and centres it.
    for (let i = 0; i < 12; i++) {
      camera.position.copy(target).addScaledVector(LOOK_FROM, distance);
      camera.lookAt(target);
      camera.updateMatrixWorld();
      let [widest, low, high] = [0, 1, -1];
      for (const corner of corners) {
        seen.copy(corner).project(camera);
        widest = Math.max(widest, Math.abs(seen.x));
        low = Math.min(low, seen.y);
        high = Math.max(high, seen.y);
      }
      target.z -= ((low + high) / 2) * distance * 0.3;
      distance *= Math.max(widest, (high - low) / 2) / 0.95;
    }
    controls.current?.target.copy(target);
    controls.current?.update();
    invalidate();
  }, [camera, size, reach, spots, invalidate]);

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enablePan={false}
      minDistance={18}
      maxDistance={reach * 8}
      minPolarAngle={0.35}
      maxPolarAngle={1.25}
      minAzimuthAngle={-1}
      maxAzimuthAngle={1}
      onStart={() => {
        moved.current = true;
      }}
    />
  );
}

function Ground({ surfaces, reach }: { surfaces: Surfaces; reach: number }) {
  const geometry = useMemo(() => {
    const radius = reach * 1.75;
    const circle = new THREE.CircleGeometry(radius, 96);
    const uv = circle.getAttribute('uv');
    circle.setAttribute('uv1', uv.clone());
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * radius * 0.4, uv.getY(i) * radius * 0.4);
    return circle.rotateX(-Math.PI / 2);
  }, [reach]);
  return <mesh geometry={geometry} material={surfaces.grass} receiveShadow />;
}

/** Huddle itself: where every request starts, and where finished things come back. */
function Middle({ surfaces }: { surfaces: Surfaces }) {
  return (
    <group>
      <mesh material={surfaces.stone} position-y={0.09} receiveShadow castShadow>
        <cylinderGeometry args={[2.7, 2.8, 0.18, 64]} />
      </mesh>
      <mesh material={surfaces.trim} position-y={0.8} castShadow>
        <cylinderGeometry args={[0.09, 0.2, 1.4, 20]} />
      </mesh>
      <mesh material={surfaces.lamp} position-y={1.95}>
        <sphereGeometry args={[0.62, 40, 28]} />
      </mesh>
    </group>
  );
}

interface HomeProps {
  view: SpaceView;
  member: MemberView;
  spot: Spot;
  surfaces: Surfaces;
  chosen: boolean;
  onPerson: (id: string) => void;
}

function Home({ view, member, spot, surfaces, chosen, onPerson }: HomeProps) {
  const { mood } = moodOf(view, member);
  const shape = shapes();
  const isBuilt = member.status === 'joined';
  const lit = member.available;
  const door = useMemo(() => new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(hueOf(member.name) / 360, 0.42, 0.34), roughness: 0.55 }), [member.name]);
  const length = spot.radius - 2.7 - 2.6;
  const signal = mood === 'asking' ? surfaces.asking : mood === 'doing' ? surfaces.doing : mood === 'late' ? surfaces.late : null;
  const strip = useMemo(() => stretched(shape.strip, 0.2, length, 0.9), [shape, length]);
  const walk = useMemo(() => stretched(shape.strip, 1.25, length + 0.6, 1.6), [shape, length]);

  return (
    <group position={[spot.x, 0, spot.z]} rotation-y={spot.turn}>
      <group
        rotation-y={-spot.turn * 0.14}
        onClick={(e) => {
          e.stopPropagation();
          onPerson(member.id);
        }}
      >
        {isBuilt ? (
          <>
            <mesh geometry={shape.walls} material={lit ? surfaces.walls : surfaces.wallsAway} castShadow receiveShadow />
            <mesh geometry={shape.roof} material={lit ? surfaces.roof : surfaces.roofAway} castShadow receiveShadow />
            <mesh geometry={shape.trim} material={surfaces.trim} castShadow receiveShadow />
            <mesh geometry={shape.glass} material={lit ? surfaces.glassLit : surfaces.glassDark} />
            <mesh geometry={shape.door} material={door} receiveShadow />
            <mesh geometry={shape.stone} material={surfaces.stone} castShadow receiveShadow />
          </>
        ) : (
          <mesh geometry={shape.plot} material={surfaces.plot} castShadow receiveShadow />
        )}
      </group>
      <mesh geometry={walk} material={surfaces.path} position={[0, 0.02, 2.4]} receiveShadow />
      {signal && <mesh geometry={strip} material={signal} position={[0, 0.07, 2.9]} />}
      {chosen && <mesh geometry={shape.ring} material={surfaces.chosen} position-y={0.06} />}
    </group>
  );
}

/** A flat strip from a home towards the middle, with its pattern at real size. */
function stretched(strip: THREE.BufferGeometry, width: number, length: number, scale: number): THREE.BufferGeometry {
  const geometry = strip.clone().scale(width, 1, length);
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.max(1, width / scale), (uv.getY(i) * length) / scale);
  return geometry;
}

function Plants({ spots }: { spots: Spot[] }) {
  const plants = useMemo(() => placePlants(spots), [spots]);
  return (
    <>
      {(['ash', 'oak', 'bush'] as const).map((kind) => (
        <Grove key={kind} kind={kind} at={plants.filter((p) => p.kind === kind)} />
      ))}
    </>
  );
}

function Grove({ kind, at }: { kind: 'ash' | 'oak' | 'bush'; at: Plant[] }) {
  const { scene } = useGLTF(`/world/${kind}.glb`);
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const group = useMemo(() => {
    const result = new THREE.Group();
    scene.updateMatrixWorld(true);
    scene.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      const source = node as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
      const isLeaf = source.material.alphaTest > 0;
      const geometry = isLeaf ? source.geometry.clone() : source.geometry;
      const material = source.material.clone();
      if (isLeaf) {
        roundNormals(geometry);
        material.alphaToCoverage = true;
        material.alphaTest = 0.2;
        material.color.set('#e6f2c0');
      }
      const mesh = new THREE.InstancedMesh(geometry, material, at.length);
      at.forEach((p, i) => {
        const place = new THREE.Matrix4().compose(
          new THREE.Vector3(p.x, 0, p.z),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.turn),
          new THREE.Vector3().setScalar(p.size),
        );
        mesh.setMatrixAt(i, place.multiply(node.matrixWorld));
      });
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      result.add(mesh);
    });
    return result;
  }, [scene, at]);
  useEffect(() => {
    gl.shadowMap.needsUpdate = true;
    invalidate();
  }, [gl, invalidate, group]);
  return <primitive object={group} />;
}

interface Flight {
  from: THREE.Vector3;
  to: THREE.Vector3;
  start: number;
  surface: 'asking' | 'doing';
}
const FLIGHT_MS = 900;
const MAX_FLIGHTS = 8;

/** A small light travels when a question goes out, and back when something is done. Only then. */
function Parcels({ view, people, spots, surfaces }: { view: SpaceView; people: MemberView[]; spots: Spot[]; surfaces: Surfaces }) {
  const invalidate = useThree((s) => s.invalidate);
  const before = useRef<Map<string, string> | null>(null);
  const flights = useRef<Flight[]>([]);
  const group = useRef<THREE.Group>(null);

  useEffect(() => {
    const now = new Map(view.tasks.map((t) => [t.id, `${t.status}:${askedOf(t) ?? t.doneBy ?? ''}`]));
    const old = before.current;
    before.current = now;
    if (!old || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const middle = new THREE.Vector3(0, 1.95, 0);
    for (const task of view.tasks) {
      if (old.get(task.id) === now.get(task.id)) continue;
      const person = task.status === 'asking' ? askedOf(task) : task.status === 'done' ? task.doneBy : null;
      const spot = spots[people.findIndex((p) => p.id === person)];
      if (!spot) continue;
      const home = new THREE.Vector3(spot.x, 1.4, spot.z).multiply(new THREE.Vector3(0.8, 1, 0.8));
      const isDone = task.status === 'done';
      flights.current.push({ from: isDone ? home : middle, to: isDone ? middle : home, start: performance.now(), surface: isDone ? 'doing' : 'asking' });
    }
    flights.current = flights.current.slice(-MAX_FLIGHTS);
    if (flights.current.length > 0) invalidate();
  }, [view.tasks, people, spots, invalidate]);

  useFrame(() => {
    const now = performance.now();
    const running = flights.current.filter((f) => now - f.start < FLIGHT_MS);
    group.current?.children.forEach((child, i) => {
      const flight = running[i];
      child.visible = flight !== undefined;
      if (!flight) return;
      const t = (now - flight.start) / FLIGHT_MS;
      const eased = t * t * (3 - 2 * t);
      child.position.lerpVectors(flight.from, flight.to, eased);
      child.position.y += Math.sin(Math.PI * eased) * 3;
      if (child instanceof THREE.Mesh) child.material = flight.surface === 'doing' ? surfaces.doing : surfaces.lamp;
    });
    const wereRunning = flights.current.length > 0;
    flights.current = running;
    if (wereRunning) invalidate();
  });

  return (
    <group ref={group}>
      {Array.from({ length: MAX_FLIGHTS }, (_, i) => (
        <mesh key={i} geometry={shapes().ball} visible={false} />
      ))}
    </group>
  );
}

/** The same facts without 3D, for browsers that can't draw it. */
function FlatWorld({ view, people, chosen, onPerson }: Props & { people: MemberView[] }) {
  return (
    <div className="world-flat">
      {people.map((m) => {
        const { mood, line, tasks } = moodOf(view, m);
        return (
          <button
            key={m.id}
            type="button"
            className={`world-person mood-${mood}${chosen === m.id ? ' chosen' : ''}`}
            onClick={() => {
              onPerson(m.id);
            }}
          >
            <span className="world-name">
              <Avatar name={m.name} size={24} /> {m.id === view.me ? 'You' : m.name}
            </span>
            <small>{tasks.map((t) => t.title).join(', ') || line}</small>
          </button>
        );
      })}
    </div>
  );
}

class Fallback extends Component<{ flat: ReactNode; children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  override render() {
    return this.state.broken ? this.props.flat : this.props.children;
  }
}
