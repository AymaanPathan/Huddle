import { CameraControls, CameraControlsImpl, Html, PerformanceMonitor, useProgress } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Phone, PhoneIncoming } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { Component, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import * as THREE from 'three';
import { Body, positions } from '../street/Actor.tsx';
import { Cast, HUDDLE } from './cast';
import type { Label } from './cast';
import type { SpaceView } from './data';
import { groundAt, ringRadius, TREE } from './village/layout';
import { Scenery } from './village/Scenery';

// The space as a small village: everyone in it has a cottage around the green, and walks, calls and
// hands things over when the live view says so. Huddle waits under the oak in the middle.

interface Props {
  view: SpaceView;
  chosen: string | null;
  onPerson: (id: string | null) => void;
  onHuddle: () => void;
}

export default function World({ view, chosen, onPerson, onHuddle }: Props) {
  const cast = useMemo(() => new Cast(), []);
  const [free, setFree] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const [dpr, setDpr] = useState(() => Math.min(window.devicePixelRatio, 1.5));

  useEffect(() => {
    cast.update(view);
  }, [cast, view]);
  // Choosing someone always brings the camera back.
  const [seen, setSeen] = useState(chosen);
  if (seen !== chosen) {
    setSeen(chosen);
    if (chosen) setFree(false);
  }

  return (
    <div className="street-stage">
      <ErrorBoundary fallback={<p className="street-fail">This device can’t show the village. Everything else works.</p>}>
        <Canvas
          className="street-canvas"
          shadows={{ type: THREE.PCFShadowMap }}
          dpr={dpr}
          camera={{ fov: 38, near: 0.1, far: 600, position: [0, 14, 34] }}
          gl={{ antialias: true, powerPreference: 'high-performance', toneMapping: THREE.AgXToneMapping, toneMappingExposure: 1.05 }}
          onPointerMissed={(e) => {
            // Name tags sit inside the 3D view, but a click on one is not a click on the ground.
            if (e.target instanceof Element && e.target.closest('.ptag-name')) return;
            onPerson(null);
          }}
        >
          <PerformanceMonitor
            flipflops={3}
            onDecline={() => {
              setDpr((d) => Math.max(0.75, d - 0.25));
            }}
          />
          <Suspense fallback={null}>
            <Scene
              cast={cast}
              view={view}
              chosen={chosen}
              free={free}
              onFree={() => {
                setFree(true);
              }}
              onDrawn={() => {
                setDrawn(true);
              }}
              onPerson={onPerson}
              onHuddle={onHuddle}
            />
          </Suspense>
        </Canvas>
      </ErrorBoundary>
      <div className="street-shade" aria-hidden="true" />
      <Loader drawn={drawn} />
      {free && (
        <button
          type="button"
          className="street-follow"
          onClick={() => {
            setFree(false);
            onPerson(null);
          }}
        >
          Back to the village
        </button>
      )}
    </div>
  );
}

interface SceneProps {
  cast: Cast;
  view: SpaceView;
  chosen: string | null;
  free: boolean;
  onFree: () => void;
  onDrawn: () => void;
  onPerson: (id: string | null) => void;
  onHuddle: () => void;
}

function Scene({ cast, view, chosen, free, onFree, onDrawn, onPerson, onHuddle }: SceneProps) {
  const labels = useSyncExternalStore(cast.subscribe, cast.getLabels);
  const frames = useRef(0);
  useFrame((_, delta) => {
    cast.tick(Math.min(delta, 0.1));
    // The first pictures take longest, while the graphics card gets ready.
    if (++frames.current === 5) onDrawn();
  }, -1);

  // Read once per member list change: the cast adds actors when the view arrives.
  const ids = [HUDDLE, ...view.members.map((m) => m.id)];
  return (
    <>
      <Scenery count={view.members.length} />
      {ids.map((id) => {
        const actor = cast.actors.get(id);
        if (!actor) return null;
        const label = labels[id];
        const open = id === HUDDLE ? onHuddle : () => {
          onPerson(id);
        };
        return (
          <Body
            key={`${id}-${actor.model}`}
            id={id}
            model={actor.model}
            home={actor.person.at}
            person={() => actor.person}
            glow={() => cast.glowOf(id)}
            pace={() => 1}
            ground={groundAt}
            onArrived={() => {
              cast.arrived(id);
            }}
            onClick={open}
          >
            {label && <NameTag label={label} chosen={chosen === id} isHuddle={id === HUDDLE} onClick={open} />}
          </Body>
        );
      })}
      <Camera cast={cast} chosen={chosen} free={free} onFree={onFree} radius={ringRadius(view.members.length)} />
    </>
  );
}

const MOOD_TEXT: Partial<Record<Label['mood'], string>> = { late: 'late', doing: 'doing', asking: 'asking', calling: 'calling', free: 'free' };

/** Name, what they are doing, and what they just said. */
function NameTag({ label, chosen, isHuddle, onClick }: { label: Label; chosen: boolean; isHuddle: boolean; onClick: () => void }) {
  const Icon = label.glow === 'ringing' ? PhoneIncoming : label.glow === 'call' ? Phone : null;
  return (
    <Html center zIndexRange={[20, 10]} className="ptag-wrap">
      <div
        className={`ptag mood-${label.mood} ${label.glow ? `glow-${label.glow}` : ''} ${chosen ? 'chosen' : ''}`}
        style={{ '--lift': label.lift } as React.CSSProperties}
      >
        <AnimatePresence>
          {label.saying && (
            <motion.p
              key={label.saying}
              className={isHuddle ? 'ptag-says from-huddle' : 'ptag-says'}
              initial={{ opacity: 0, y: 8, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22 }}
            >
              {label.saying}
            </motion.p>
          )}
        </AnimatePresence>
        <button type="button" className="ptag-name" onClick={onClick} title={isHuddle ? 'Talk to Huddle' : `See ${label.name}`}>
          <strong>
            {Icon ? <Icon size={12} /> : <i className={`dot ${MOOD_TEXT[label.mood] ?? ''}`} />}
            {label.name}
          </strong>
          <span>{label.line}</span>
        </button>
      </div>
    </Html>
  );
}

type Framing = [x: number, y: number, z: number, lookX: number, lookY: number, lookZ: number];

/** The whole village from the pond side, a little above the roofs, slowly drifting round. */
function overview(radius: number, aspect: number, drift: number): Framing {
  const tall = aspect < 0.9;
  const distance = radius * (tall ? 3.1 : 1.8) + 5;
  // The panels sit on the left on wide screens, so look a little to the left of the middle.
  const turn = Math.sin(drift * 0.035) * 0.32;
  const pitch = tall ? 0.55 : 0.33;
  const look: [number, number, number] = [0, 2.2, TREE[1] - radius * 0.3];
  return [look[0] + Math.sin(turn) * Math.cos(pitch) * distance, look[1] + Math.sin(pitch) * distance, look[2] + Math.cos(turn) * Math.cos(pitch) * distance, ...look];
}

/** Close enough to see their face, from the green they look out on. */
function closeUp(cast: Cast, id: string): Framing | null {
  const p = positions.get(id);
  const actor = cast.actors.get(id);
  if (!p || !actor) return null;
  const f = actor.person.path ? Math.atan2(-p.x, -p.z) : actor.person.facing;
  const [fx, fz] = [Math.sin(f), Math.cos(f)];
  return [p.x + fx * 5.2 + fz * 1.4, p.y + 2.4, p.z + fz * 5.2 - fx * 1.4, p.x, p.y + 1.25, p.z];
}

function Camera({ cast, chosen, free, onFree, radius }: { cast: Cast; chosen: string | null; free: boolean; onFree: () => void; radius: number }) {
  const controls = useRef<CameraControlsImpl>(null);
  const size = useThree((s) => s.size);
  const time = useRef(0);
  const started = useRef(false);
  const drift = useRef(0);
  const filmed = useRef('');
  const look = useMemo(() => new THREE.Vector3(), []);
  const goal = useMemo(() => new THREE.Vector3(), []);
  const buttons = useMemo(
    () => ({ left: CameraControlsImpl.ACTION.ROTATE, middle: CameraControlsImpl.ACTION.DOLLY, right: CameraControlsImpl.ACTION.TRUCK, wheel: CameraControlsImpl.ACTION.DOLLY }),
    [],
  );

  useFrame((_, delta) => {
    const c = controls.current;
    if (!c || free) {
      filmed.current = '';
      return;
    }
    const who = chosen ?? (cast.shot.kind === 'person' ? cast.shot.id : null);
    time.current += Math.min(delta, 0.1);
    const close = who ? closeUp(cast, who) : null;
    const framing = close ?? overview(radius, size.width / size.height, time.current);
    const [x, y, z, lx, ly, lz] = framing;
    const key = who ?? 'street';
    if (filmed.current !== key) {
      const far = c.getTarget(look).distanceTo(goal.set(lx, ly, lz)) > 14 && who !== null;
      c.smoothTime = who ? 0.8 : 1.4;
      if (!started.current) void c.setLookAt(x, y, z, lx, ly, lz, false);
      // Long jumps cut, short ones glide.
      else if (far) void c.setLookAt(x + 0.6, y + 0.3, z + 0.9, lx, ly, lz, false);
      filmed.current = key;
      started.current = true;
      drift.current = 0;
    }
    drift.current += Math.min(delta, 0.1);
    const sway = who ? Math.sin(drift.current * 0.21) * 0.12 : 0;
    void c.setLookAt(x + sway, y, z, lx, ly, lz, true);
  });

  useEffect(() => {
    controls.current?.setBoundary(new THREE.Box3(new THREE.Vector3(-radius * 2.5, 0.8, -radius * 2.5), new THREE.Vector3(radius * 2.5, radius * 2.2, radius * 3.2)));
  }, [radius]);

  return (
    <CameraControls
      ref={controls}
      makeDefault
      mouseButtons={buttons}
      minDistance={2}
      maxDistance={radius * 4}
      minPolarAngle={0.3}
      maxPolarAngle={1.5}
      dollySpeed={0.5}
      draggingSmoothTime={0.12}
      onControlStart={onFree}
    />
  );
}

function Loader({ drawn }: { drawn: boolean }) {
  const { progress } = useProgress();
  return (
    <AnimatePresence>
      {!drawn && (
        <motion.div className="street-loading" exit={{ opacity: 0 }} transition={{ duration: 0.8 }} role="status">
          <p>Walking into the village</p>
          <span className="street-bar">
            <span style={{ transform: `scaleX(${String(progress / 100)})` }} />
          </span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

class ErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
