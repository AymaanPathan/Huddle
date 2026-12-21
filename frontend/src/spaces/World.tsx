import { Line, OrbitControls, RoundedBox } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import type { ThreeEvent } from '@react-three/fiber';
import { Phone, Plus } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { Component, useLayoutEffect, useMemo, useRef } from 'react';
import type { ComponentRef, ReactNode, RefObject } from 'react';
import * as THREE from 'three';
import { moodOf } from './data';
import type { MemberView, SpaceView, TaskView } from './data';
import { BLOCK, FLOOR, MOST_FLOORS, PLOT, plotsFor, routeTo } from './plots';
import type { Plot } from './plots';

interface Props {
  view: SpaceView;
  chosen: string | null;
  onPerson: (id: string) => void;
  /** Given when the viewer may add people: shows the next free plot. */
  onAdd: (() => void) | null;
}

const COLOURS = {
  ground: '#e9ecf0',
  plot: '#f6f7f9',
  slab: '#ffffff',
  glass: '#b4c0ce',
  street: '#dde2e8',
  ink: '#171c24',
  accent: '#2748e8',
  asking: '#f0a51f',
  yes: '#1fa871',
  late: '#e0444b',
} as const;

type FloorKind = 'glass' | 'asking' | 'yes' | 'late';
interface FloorInfo {
  key: string;
  kind: FloorKind;
}

const kindOf = (task: TaskView): FloorKind => (task.late ? 'late' : task.status === 'accepted' ? 'yes' : 'asking');

/** A ground floor, one floor for each task they finished, and on top the tasks they have now. */
function floorsOf(view: SpaceView, member: MemberView): FloorInfo[] {
  if (member.status !== 'joined') return [];
  const now = moodOf(view, member).tasks.slice(0, 4);
  const finished = Math.min(member.helped, MOST_FLOORS - 1 - now.length);
  return [
    ...Array.from({ length: finished + 1 }, (_, i): FloorInfo => ({ key: `done-${String(i)}`, kind: 'glass' })),
    ...now.map((t): FloorInfo => ({ key: t.id, kind: kindOf(t) })),
  ];
}

/**
 * The huddle as an architect's model. Nothing in it is guessed: an empty plot is someone who hasn't joined,
 * a plain floor is a finished task, a coloured floor is a task they have now, and a route leads to everyone
 * Huddle is waiting for or counting on. It only draws a frame when something changes.
 */
export default function World(props: Props) {
  const { view, chosen, onPerson, onAdd } = props;
  const people = view.members.filter((m) => m.status !== 'declined');
  const labels = useRef<HTMLDivElement>(null);
  const compact = people.length > 9;
  const tags = people.map((m) => <PersonLabel key={m.id} view={view} member={m} chosen={chosen === m.id} compact={compact} onPerson={onPerson} />);
  const flat = <div className="world-flat">{tags}</div>;
  return (
    <Fallback flat={flat}>
      <Canvas flat orthographic frameloop="demand" shadows="percentage" dpr={[1, 2]} camera={{ near: -100, far: 300, position: [40, 42, 40], zoom: 40 }}>
        <Scene {...props} people={people} labels={labels} />
      </Canvas>
      <div className="world-labels" ref={labels}>
        {tags}
        {onAdd && (
          <div className="world-label">
            <button type="button" className="world-add" onClick={onAdd}>
              <Plus size={13} /> Add a person
            </button>
          </div>
        )}
      </div>
    </Fallback>
  );
}

function PersonLabel({ view, member, chosen, compact, onPerson }: Omit<Props, 'chosen' | 'onAdd'> & { member: MemberView; chosen: boolean; compact: boolean }) {
  const { mood, line, tasks } = moodOf(view, member);
  const first = tasks[0];
  return (
    <div className="world-label">
      <button
        type="button"
        className={`world-person mood-${mood}${chosen ? ' chosen' : ''}`}
        title={`${line}. ${String(member.helped)} done in 30 days`}
        onClick={() => {
          onPerson(member.id);
        }}
      >
        <span className="world-name">
          {mood === 'calling' ? <Phone size={11} /> : <i />}
          {member.id === view.me ? 'You' : member.name}
        </span>
        {!compact && (
          <small>
            {first && mood !== 'calling' ? first.title : line}
            {mood !== 'calling' && tasks.length > 1 && ` +${String(tasks.length - 1)}`}
          </small>
        )}
      </button>
    </div>
  );
}

function Scene({ view, chosen, onPerson, onAdd, people, labels }: Props & { people: MemberView[]; labels: RefObject<HTMLDivElement | null> }) {
  const invalidate = useThree((s) => s.invalidate);
  const count = people.length + (onAdd ? 1 : 0);
  const plots = useMemo(() => plotsFor(count), [count]);
  const towers = people.map((m) => floorsOf(view, m));
  const tops = plots.map((_, i) => Math.max(0.2, (towers[i]?.length ?? 0) * FLOOR + 0.35));
  const size = Math.max(...plots.map((p) => Math.max(Math.abs(p.x), Math.abs(p.z))), BLOCK) + BLOCK;

  useLayoutEffect(() => {
    invalidate();
  }, [invalidate, view, chosen]);

  return (
    <>
      <ambientLight intensity={1.75} />
      <directionalLight
        position={[-size * 0.5, size * 1.5, size * 0.9]}
        intensity={1.7}
        castShadow
        shadow-mapSize={[4096, 4096]}
        shadow-camera-left={-size * 1.5}
        shadow-camera-right={size * 1.5}
        shadow-camera-top={size * 1.5}
        shadow-camera-bottom={-size * 1.5}
        shadow-camera-far={size * 5}
        shadow-normalBias={0.04}
        shadow-radius={5}
      />
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[400, 400]} />
        <meshLambertMaterial color={COLOURS.ground} />
      </mesh>
      <Streets plots={plots} />
      <Middle />
      {people.map((member, i) => {
        const plot = plots[i];
        return (
          plot && <Building key={member.id} member={member} plot={plot} floors={towers[i] ?? []} order={i} chosen={chosen === member.id} onPerson={onPerson} />
        );
      })}
      {onAdd && plots.at(-1) && <Outline plot={plots.at(-1) ?? { x: 0, z: 0 }} colour="#a9b2bd" />}
      {people.map((member, i) => {
        const plot = plots[i];
        const task = moodOf(view, member).tasks.find((t) => t.late) ?? moodOf(view, member).tasks[0];
        return plot && task && member.status === 'joined' && <Route key={`${member.id}-${task.id}-${task.status}`} plot={plot} kind={kindOf(task)} lane={((i % 5) - 2) * 0.17} />;
      })}
      <Camera plots={plots} />
      <PlaceLabels labels={labels} plots={plots} tops={tops} />
    </>
  );
}

/** Flat lanes between the plots, so the routes have something to run along. */
function Streets({ plots }: { plots: Plot[] }) {
  const far = Math.max(...plots.map((p) => Math.max(Math.abs(p.x), Math.abs(p.z))), BLOCK) / BLOCK;
  const long = (far * 2 + 1) * BLOCK + 0.9;
  const lanes = Array.from({ length: far * 2 + 2 }, (_, i) => (i - far - 0.5) * BLOCK);
  return lanes.map((at) => (
    <group key={at}>
      <mesh position={[at, 0.004, 0]} rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[0.9, long]} />
        <meshLambertMaterial color={COLOURS.street} />
      </mesh>
      <mesh position={[0, 0.006, at]} rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[long, 0.9]} />
        <meshLambertMaterial color={COLOURS.street} />
      </mesh>
    </group>
  ));
}

/** Window frames, drawn once and tinted by each floor's colour. */
const windows = (() => {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 32;
  const draw = canvas.getContext('2d');
  if (draw) {
    draw.fillStyle = '#ffffff';
    draw.fillRect(0, 0, 256, 32);
    draw.fillStyle = '#c3c8ce';
    for (let x = 0; x < 256; x += 32) draw.fillRect(x, 0, 4, 32);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
})();

/** Huddle's mark, standing in the middle. */
function Middle() {
  return (
    <group>
      <RoundedBox args={[PLOT, 0.1, PLOT]} radius={0.05} position={[0, 0.05, 0]} receiveShadow>
        <meshLambertMaterial color={COLOURS.plot} />
      </RoundedBox>
      {(
        [
          [0.62, 0.62, 0.5, COLOURS.ink],
          [-0.62, 0.62, 0.5, COLOURS.ink],
          [0, -0.55, 1.05, COLOURS.accent],
        ] as const
      ).map(([x, z, tall, colour]) => (
        <RoundedBox key={`${String(x)}${String(z)}`} args={[1.05, tall, 1.05]} radius={0.1} position={[x, tall / 2 + 0.1, z]} castShadow receiveShadow>
          <meshLambertMaterial color={colour} />
        </RoundedBox>
      ))}
    </group>
  );
}

const ease = (t: number) => 1 - (1 - t) ** 3;

/** Grows out of the ground once, then rests. */
function Rise({ y, delay, children }: { y: number; delay: number; children: ReactNode }) {
  const still = useReducedMotion();
  const group = useRef<THREE.Group>(null);
  const at = useRef(-delay);
  useFrame((state, passed) => {
    if (!group.current || at.current >= 1) return;
    at.current = still ? 1 : Math.min(1, at.current + Math.min(passed, 0.04) / 0.55);
    const grown = ease(Math.max(0, at.current));
    group.current.scale.set(1, Math.max(0.001, grown), 1);
    group.current.position.y = y * grown;
    group.current.visible = grown > 0;
    state.invalidate();
  });
  useFrame(() => {
    // A floor below may have come or gone.
    if (group.current && at.current >= 1) group.current.position.y = y;
  });
  return (
    <group ref={group} visible={false}>
      {children}
    </group>
  );
}

interface BuildingProps {
  member: MemberView;
  plot: Plot;
  floors: FloorInfo[];
  order: number;
  chosen: boolean;
  onPerson: (id: string) => void;
}

function Building({ member, plot, floors, order, chosen, onPerson }: BuildingProps) {
  // A little different for everyone, and always the same for one person.
  const seed = Array.from(member.name).reduce((sum, letter) => sum + letter.charCodeAt(0), 0);
  const wide = 1.65 + (seed % 4) * 0.12;
  const deep = 1.65 + (Math.floor(seed / 4) % 4) * 0.12;
  const handlers = {
    onClick: (e: ThreeEvent<MouseEvent>) => {
      e.stopPropagation();
      if (e.delta < 5) onPerson(member.id);
    },
    onPointerOver: () => {
      document.body.style.cursor = 'pointer';
    },
    onPointerOut: () => {
      document.body.style.cursor = '';
    },
  };
  if (member.status !== 'joined') {
    return (
      <group {...handlers}>
        <Outline plot={plot} colour={chosen ? COLOURS.accent : '#8b96a3'} />
        <mesh position={[plot.x, 0.01, plot.z]} rotation-x={-Math.PI / 2}>
          <planeGeometry args={[PLOT, PLOT]} />
          <meshLambertMaterial color="#eef0f3" />
        </mesh>
      </group>
    );
  }
  return (
    <group position={[plot.x, 0, plot.z]} {...handlers}>
      <RoundedBox args={[PLOT, 0.1, PLOT]} radius={0.05} position={[0, 0.05, 0]} receiveShadow>
        <meshLambertMaterial color={chosen ? COLOURS.accent : COLOURS.plot} />
      </RoundedBox>
      {floors.map((floor, i) => (
        <Rise key={floor.key} y={0.1 + i * FLOOR} delay={Math.min(order * 0.12, 0.8) + i * 0.12}>
          <mesh position={[0, (FLOOR - 0.12) / 2, 0]} castShadow receiveShadow>
            <boxGeometry args={[wide - 0.16, FLOOR - 0.12, deep - 0.16]} />
            <meshLambertMaterial map={windows} color={COLOURS[floor.kind]} />
          </mesh>
          <RoundedBox args={[wide, 0.12, deep]} radius={0.03} position={[0, FLOOR - 0.06, 0]} castShadow receiveShadow>
            <meshLambertMaterial color={COLOURS.slab} />
          </RoundedBox>
        </Rise>
      ))}
    </group>
  );
}

function Outline({ plot, colour }: { plot: Plot; colour: string }) {
  const h = PLOT / 2;
  const points = [
    [-h, -h],
    [h, -h],
    [h, h],
    [-h, h],
    [-h, -h],
  ].map(([x = 0, z = 0]) => [plot.x + x, 0.04, plot.z + z] as [number, number, number]);
  return <Line points={points} color={colour} lineWidth={1.5} dashed dashSize={0.22} gapSize={0.16} />;
}

/** Dashed while Huddle waits for an answer. A marker runs along it once when it appears. */
function Route({ plot, kind, lane }: { plot: Plot; kind: FloorKind; lane: number }) {
  const still = useReducedMotion();
  const marker = useRef<THREE.Mesh>(null);
  const at = useRef(0);
  const curve = useMemo(() => {
    const path = new THREE.CurvePath<THREE.Vector3>();
    const corners = routeTo(plot, lane).map(([x, z]) => new THREE.Vector3(x, 0.13, z));
    let from = corners[0] ?? new THREE.Vector3();
    corners.slice(1).forEach((corner, i) => {
      const next = corners[i + 2];
      if (!next) {
        path.add(new THREE.LineCurve3(from, corner));
        return;
      }
      const round = (to: THREE.Vector3) => corner.clone().add(to.clone().sub(corner).clampLength(0, 0.5));
      const start = round(from);
      const end = round(next);
      path.add(new THREE.LineCurve3(from, start));
      path.add(new THREE.QuadraticBezierCurve3(start, corner, end));
      from = end;
    });
    return path;
  }, [plot, lane]);
  const points = useMemo(() => curve.getSpacedPoints(90), [curve]);
  useFrame((state, passed) => {
    if (!marker.current || at.current > 1) return;
    at.current += still ? 2 : Math.min(passed, 0.04) / 1.4;
    marker.current.visible = at.current <= 1;
    curve.getPointAt(Math.min(1, kind === 'asking' ? at.current : 1 - at.current), marker.current.position);
    state.invalidate();
  });
  return (
    <>
      <Line points={points} color={COLOURS[kind]} worldUnits lineWidth={0.12} dashed={kind === 'asking'} dashSize={0.28} gapSize={0.2} />
      <mesh ref={marker} visible={false}>
        <sphereGeometry args={[0.16, 20, 14]} />
        <meshBasicMaterial color={COLOURS[kind]} />
      </mesh>
    </>
  );
}

/** Fits the whole town in the picture, until someone moves it themselves. */
function Camera({ plots }: { plots: Plot[] }) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const moved = useRef(false);

  useLayoutEffect(() => {
    if (moved.current || !(camera instanceof THREE.OrthographicCamera)) return;
    camera.position.set(40, 42, 40);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const h = PLOT / 2;
    const corner = new THREE.Vector3();
    const box = new THREE.Box2();
    for (const p of [{ x: 0, z: 0 }, ...plots]) {
      for (const [dx, dz] of [
        [-h, -h],
        [-h, h],
        [h, -h],
        [h, h],
      ] as const) {
        corner.set(p.x + dx, 0, p.z + dz).applyMatrix4(camera.matrixWorldInverse);
        box.expandByPoint(new THREE.Vector2(corner.x, corner.y));
      }
    }
    const narrow = size.width < 600;
    const wide = box.max.x - box.min.x;
    const tall = box.max.y - box.min.y;
    // Room for labels, the numbers on top and the legend below.
    camera.zoom = Math.min(58, (size.width - (narrow ? 32 : 72)) / wide, (size.height - (narrow ? 80 : 220)) / tall);
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    const middle = right.multiplyScalar((box.min.x + box.max.x) / 2).add(up.multiplyScalar((box.min.y + box.max.y) / 2 + (narrow ? 10 : 28) / camera.zoom));
    camera.position.add(middle);
    camera.updateProjectionMatrix();
    if (controls.current) {
      controls.current.target.copy(middle);
      controls.current.update();
    }
    invalidate();
  }, [camera, size, plots, invalidate]);

  return (
    <OrbitControls
      ref={controls}
      enableDamping={false}
      minPolarAngle={0.35}
      maxPolarAngle={1.2}
      minZoom={10}
      maxZoom={110}
      onStart={() => {
        moved.current = true;
      }}
    />
  );
}

/** Keeps each label above its building. The labels are normal page elements; only their place comes from the model. */
function PlaceLabels({ labels, plots, tops }: { labels: RefObject<HTMLDivElement | null>; plots: Plot[]; tops: number[] }) {
  const at = useMemo(() => new THREE.Vector3(), []);
  const up = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera, size }) => {
    up.setFromMatrixColumn(camera.matrixWorld, 1);
    const elements = labels.current?.children;
    if (!elements) return;
    for (let i = 0; i < elements.length; i++) {
      const element = elements[i];
      const plot = plots[i];
      if (!(element instanceof HTMLElement) || !plot) continue;
      // Past the far corner of the roof, from wherever it is seen.
      at.set(plot.x, tops[i] ?? 0, plot.z).addScaledVector(up, tops[i] ? 0.75 : 0.2).project(camera);
      element.style.transform = `translate(${(((at.x + 1) / 2) * size.width).toFixed(1)}px, ${(((1 - at.y) / 2) * size.height).toFixed(1)}px) translate(-50%, -100%)`;
      // Closer buildings cover the ones behind.
      element.style.zIndex = String(Math.round((1 - at.z) * 5000));
      element.style.visibility = 'visible';
    }
  });
  return null;
}

/** Without WebGL the same people are shown as a plain list. */
class Fallback extends Component<{ flat: ReactNode; children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  override render() {
    return this.state.broken ? this.props.flat : this.props.children;
  }
}
