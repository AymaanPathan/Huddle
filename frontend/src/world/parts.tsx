import { Html, QuadraticBezierLine } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { QuadraticBezierCurve3, Vector3 } from 'three';
import type { Group, Mesh } from 'three';
import { Character } from './Character';
import type { Doing, Look } from './Character';
import { hsl } from './layout';
import type { Vec } from './layout';

// Everything in the world is built from a few simple shapes, flat-shaded.


export function Island({ radius, night }: { radius: number; night: boolean }) {
  return (
    <group>
      {/* Grass top */}
      <mesh position={[0, -0.15, 0]} receiveShadow>
        <cylinderGeometry args={[radius, radius * 0.97, 0.3, 9]} />
        <meshStandardMaterial color={night ? '#8db98f' : '#9fd27c'} flatShading />
      </mesh>
      {/* Earth underneath, so it floats */}
      <mesh position={[0, -1.6, 0]}>
        <cylinderGeometry args={[radius * 0.97, radius * 0.45, 2.6, 9]} />
        <meshStandardMaterial color={night ? '#a88a7a' : '#c08a5c'} flatShading />
      </mesh>
      <mesh position={[0, -3.5, 0]}>
        <coneGeometry args={[radius * 0.45, 1.8, 9]} />
        <meshStandardMaterial color={night ? '#8d7365' : '#9c6a45'} flatShading />
      </mesh>
    </group>
  );
}

/** A flat path from one place to another. */
export function Road({ from, to }: { from: Vec; to: Vec }) {
  const dx = to[0] - from[0];
  const dz = to[2] - from[2];
  const length = Math.hypot(dx, dz);
  return (
    <mesh position={[(from[0] + to[0]) / 2, 0.01, (from[2] + to[2]) / 2]} rotation={[0, Math.atan2(dx, dz), 0]} receiveShadow>
      <boxGeometry args={[0.85, 0.02, length]} />
      <meshStandardMaterial color="#efe0bf" flatShading />
    </mesh>
  );
}

interface HouseProps {
  pos: Vec;
  facing: number;
  hue: number;
  night: boolean;
  /** Lights on inside. */
  lit: boolean;
  big?: boolean;
  glow?: 'red' | 'green' | 'accent' | null;
  onPick?: () => void;
  children?: ReactNode;
}

export function House({ pos, facing, hue, night, lit, big, glow, onPick, children }: HouseProps) {
  const window = night && lit ? '#ffcf7a' : '#2b3440';
  return (
    <group position={pos} rotation={[0, facing, 0]}>
      <group
        scale={big ? 2.2 : 1.6}
        onClick={(e) => {
          e.stopPropagation();
          onPick?.();
        }}
        onPointerOver={() => {
          if (onPick) document.body.style.cursor = 'pointer';
        }}
        onPointerOut={() => {
          document.body.style.cursor = '';
        }}
      >
        <mesh position={[0, 0.5, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.4, 1, 1.3]} />
          <meshStandardMaterial color={hsl(hue, 30, night ? 80 : 93)} flatShading />
        </mesh>
        <mesh position={[0, 1.38, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
          <coneGeometry args={[1.22, 0.85, 4]} />
          <meshStandardMaterial color={hsl(hue, 60, night ? 50 : 58)} flatShading />
        </mesh>
        <mesh position={[0.42, 1.55, -0.2]} castShadow>
          <boxGeometry args={[0.18, 0.5, 0.18]} />
          <meshStandardMaterial color="#6b5a52" flatShading />
        </mesh>
        <mesh position={[0, 0.3, 0.66]}>
          <boxGeometry args={[0.32, 0.6, 0.03]} />
          <meshStandardMaterial color={hsl(hue, 40, 22)} flatShading />
        </mesh>
        {[-0.42, 0.42].map((x) => (
          <mesh key={x} position={[x, 0.62, 0.66]}>
            <boxGeometry args={[0.26, 0.26, 0.03]} />
            <meshStandardMaterial color={window} emissive={window} emissiveIntensity={night && lit ? 1.4 : 0} />
          </mesh>
        ))}
        {night && lit && <pointLight position={[0, 0.7, 1.1]} color="#ffb860" intensity={2.2} distance={3.5} />}
      </group>
      {glow && <GlowRing color={glow} radius={big ? 2.6 : 1.9} />}
      {children}
    </group>
  );
}

const GLOW = { red: '#ff4d57', green: '#4fe39a', accent: '#2748e8' } as const;

/** A pulsing ring on the ground. */
export function GlowRing({ color, radius }: { color: keyof typeof GLOW; radius: number }) {
  const ref = useRef<Mesh>(null);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    const s = 1 + Math.sin(clock.elapsedTime * 3) * 0.06;
    ref.current.scale.set(s, s, 1);
  });
  return (
    <mesh ref={ref} position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[radius, radius + 0.12, 40]} />
      <meshBasicMaterial color={GLOW[color]} transparent opacity={0.9} />
    </mesh>
  );
}

export type PersonState = Exclude<Doing, 'walking'>;

/** A person at their home: alive, and showing what they are doing. */
export function Person({ look, state, wander, scale = 1, seed = 0 }: { look: Look; state: PersonState; wander?: boolean; scale?: number; seed?: number }) {
  return (
    <group>
      <Character look={look} doing={state} wander={wander} scale={scale} seed={seed} />
      {state === 'ringing' && <RingWaves />}
      {state === 'said-yes' && <GlowRing color="green" radius={0.45} />}
    </group>
  );
}

/** Rings going out from a ringing phone. */
function RingWaves() {
  const ref = useRef<Group>(null);
  useFrame(({ clock }) => {
    ref.current?.children.forEach((child, i) => {
      const t = (clock.elapsedTime * 0.9 + i * 0.5) % 1;
      child.scale.setScalar(0.4 + t * 1.6);
      const { material } = child as unknown as { material: { opacity: number } };
      material.opacity = 1 - t;
    });
  });
  return (
    <group ref={ref} position={[0, 1.7, 0]}>
      {[0, 1].map((i) => (
        <mesh key={i}>
          <torusGeometry args={[0.35, 0.025, 6, 24]} />
          <meshBasicMaterial color="#ff8a4c" transparent />
        </mesh>
      ))}
    </group>
  );
}

/** The Huddle tower: every call goes through it. */
export function Tower({ pos, busy }: { pos: Vec; busy: boolean }) {
  const light = useRef<Mesh>(null);
  useFrame(({ clock }) => {
    if (!light.current) return;
    const s = busy ? 1 + Math.sin(clock.elapsedTime * 8) * 0.25 : 1 + Math.sin(clock.elapsedTime * 2) * 0.08;
    light.current.scale.setScalar(s);
  });
  return (
    <group position={pos} scale={1.3}>
      <mesh position={[0, 0.25, 0]} castShadow>
        <cylinderGeometry args={[0.7, 0.9, 0.5, 6]} />
        <meshStandardMaterial color="#8d8a99" flatShading />
      </mesh>
      <mesh position={[0, 2, 0]} castShadow>
        <cylinderGeometry args={[0.08, 0.28, 3.2, 5]} />
        <meshStandardMaterial color="#c9c6d2" flatShading />
      </mesh>
      {[0.9, 1.7, 2.5].map((y) => (
        <mesh key={y} position={[0, y, 0]}>
          <torusGeometry args={[0.32 - y * 0.06, 0.03, 4, 6]} />
          <meshStandardMaterial color="#9a97a6" flatShading />
        </mesh>
      ))}
      <mesh ref={light} position={[0, 3.7, 0]}>
        <icosahedronGeometry args={[0.2, 0]} />
        <meshStandardMaterial color="#ff7a3d" emissive="#ff7a3d" emissiveIntensity={2.5} />
      </mesh>
      <pointLight position={[0, 3.7, 0]} color="#ff7a3d" intensity={busy ? 8 : 3} distance={6} />
      <Tag position={[0, 4.4, 0]} small>
        Huddle
      </Tag>
    </group>
  );
}

export function Shop({ pos, kind }: { pos: Vec; kind: 'pharmacy' | 'hospital' }) {
  const cross = kind === 'pharmacy' ? '#3ccf7a' : '#ff4d57';
  const facing = Math.atan2(-pos[0], -pos[2]);
  return (
    <group position={pos} rotation={[0, facing, 0]} scale={1.5}>
      <mesh position={[0, kind === 'hospital' ? 0.75 : 0.5, 0]} castShadow receiveShadow>
        <boxGeometry args={kind === 'hospital' ? [1.8, 1.5, 1.3] : [1.4, 1, 1.1]} />
        <meshStandardMaterial color={kind === 'hospital' ? '#e8e6ef' : '#d9efe2'} flatShading />
      </mesh>
      <mesh position={[0, kind === 'hospital' ? 1.55 : 1.05, 0]}>
        <boxGeometry args={kind === 'hospital' ? [1.9, 0.1, 1.4] : [1.5, 0.1, 1.2]} />
        <meshStandardMaterial color="#77737f" flatShading />
      </mesh>
      <group position={[0, kind === 'hospital' ? 1.05 : 0.68, kind === 'hospital' ? 0.67 : 0.57]}>
        <mesh>
          <boxGeometry args={[0.36, 0.11, 0.03]} />
          <meshStandardMaterial color={cross} emissive={cross} emissiveIntensity={0.8} />
        </mesh>
        <mesh>
          <boxGeometry args={[0.11, 0.36, 0.03]} />
          <meshStandardMaterial color={cross} emissive={cross} emissiveIntensity={0.8} />
        </mesh>
      </group>
      <Tag position={[0, kind === 'hospital' ? 2.2 : 1.7, 0]} small>
        {kind === 'pharmacy' ? 'Pharmacy' : 'Hospital'}
      </Tag>
    </group>
  );
}

export function Tree({ pos, size }: { pos: Vec; size: number }) {
  return (
    <group position={pos} scale={size}>
      <mesh position={[0, 0.25, 0]} castShadow>
        <cylinderGeometry args={[0.07, 0.1, 0.5, 5]} />
        <meshStandardMaterial color="#6b4a33" flatShading />
      </mesh>
      <mesh position={[0, 0.85, 0]} castShadow>
        <coneGeometry args={[0.42, 0.9, 6]} />
        <meshStandardMaterial color="#4f9a5a" flatShading />
      </mesh>
      <mesh position={[0, 1.25, 0]} castShadow>
        <coneGeometry args={[0.3, 0.6, 6]} />
        <meshStandardMaterial color="#62b06a" flatShading />
      </mesh>
    </group>
  );
}

/** A name tag that floats over the world, in page fonts. */
export function Tag({ position, children, small, tone }: { position: Vec; children: ReactNode; small?: boolean; tone?: string }) {
  return (
    <Html position={position} center distanceFactor={19} zIndexRange={[20, 0]} style={{ pointerEvents: 'none' }}>
      <div className={['world-tag', small && 'world-tag-small', tone && `world-tag-${tone}`].filter(Boolean).join(' ')}>{children}</div>
    </Html>
  );
}

function curveBetween(from: Vec, to: Vec, lift: number): QuadraticBezierCurve3 {
  const a = new Vector3(from[0], from[1] + 1, from[2]);
  const b = new Vector3(to[0], to[1] + 1, to[2]);
  const mid = a.clone().lerp(b, 0.5);
  mid.y += lift + a.distanceTo(b) * 0.28;
  return new QuadraticBezierCurve3(a, mid, b);
}

interface ArcProps {
  from: Vec;
  to: Vec;
  color: string;
  /** Dashes that move along: something is on its way. */
  moving?: boolean;
  /** A light travels along the arc. */
  pulse?: boolean;
  width?: number;
  lift?: number;
  label?: ReactNode;
  /** Where along the arc the label sits: 0 at the start, 1 at the end. */
  labelAt?: number;
}

/** A call or a message, drawn as an arc between two places. */
export function Arc({ from, to, color, moving, pulse, width = 2.5, lift = 0.6, label, labelAt = 0.5 }: ArcProps) {
  const curve = useMemo(() => curveBetween(from, to, lift), [from, to, lift]);
  const line = useRef<{ material: { dashOffset: number } } | null>(null);
  const dot = useRef<Mesh>(null);
  useFrame(({ clock }, delta) => {
    if (moving && line.current) line.current.material.dashOffset -= delta * 1.6;
    if (pulse && dot.current) dot.current.position.copy(curve.getPoint((clock.elapsedTime * 0.6) % 1));
  });
  const top = curve.getPoint(labelAt);
  return (
    <group>
      <QuadraticBezierLine
        // drei's line type does not expose the material well enough for refs.
        ref={line as never}
        start={curve.v0}
        mid={curve.v1}
        end={curve.v2}
        color={color}
        lineWidth={width}
        dashed={moving}
        dashSize={0.35}
        gapSize={0.25}
        transparent
        opacity={0.95}
      />
      {pulse && (
        <mesh ref={dot}>
          <icosahedronGeometry args={[0.13, 1]} />
          <meshBasicMaterial color={color} />
        </mesh>
      )}
      {label && <Tag position={[top.x, top.y + 0.3, top.z]}>{label}</Tag>}
    </group>
  );
}

/** Someone walking from one place to the next, then on to the next, and staying at the last. */
export function Walker({ path, look, loop, seconds = 6 }: { path: Vec[]; look: Look; loop?: boolean; seconds?: number }) {
  const ref = useRef<Group>(null);
  const started = useRef<number | null>(null);
  const [arrived, setArrived] = useState(false);
  useFrame(({ clock }) => {
    const group = ref.current;
    if (!group || path.length < 2) return;
    started.current ??= clock.elapsedTime;
    const legs = path.length - 1;
    let t = (clock.elapsedTime - started.current) / seconds;
    t = loop ? t % 1 : Math.min(t, 1);
    if (!loop && t >= 1 && !arrived) setArrived(true);
    const at = t * legs;
    const leg = Math.min(Math.floor(at), legs - 1);
    const a = path[leg];
    const b = path[leg + 1];
    if (!a || !b) return;
    const k = at - leg;
    group.position.set(a[0] + (b[0] - a[0]) * k, 0, a[2] + (b[2] - a[2]) * k);
    if (!arrived) group.rotation.y = Math.atan2(b[0] - a[0], b[2] - a[2]);
  });
  return (
    <group ref={ref}>
      <Character look={look} doing={arrived ? 'said-yes' : 'walking'} scale={1.5} />
    </group>
  );
}
