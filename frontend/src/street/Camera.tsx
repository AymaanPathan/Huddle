import { CameraControls, CameraControlsImpl } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { positions } from './Actor.tsx';
import type { PersonId, Shot, Story } from './story.ts';
import { PLACES } from './town.ts';

type Framing = [x: number, y: number, z: number, lookX: number, lookY: number, lookZ: number];

const at = (who: PersonId): THREE.Vector3 => positions.get(who) ?? new THREE.Vector3();

/** Where the camera stands for each kind of shot. */
function frame(shot: Shot, aspect: number): Framing {
  if (aspect < 0.9) return tallFrame(shot);
  if (shot.kind === 'street') return [3.2, 3.1, 16.6, 3, 2.1, -4];
  if (shot.kind === 'pair') {
    const a = at(shot.a);
    const b = at(shot.b);
    const x = (a.x + b.x) / 2;
    const z = (a.z + b.z) / 2;
    const y = (a.y + b.y) / 2;
    // At the counter, look past the customer. On the porch, from the steps.
    if (shot.b === 'pharmacist') return [x + 2.3, y + 1.75, a.z + 3.1, x - 0.1, y + 1.2, z];
    if (shot.b === 'dad') return [x - 0.9, y + 1.6, a.z + 3.3, x + 0.55, y + 1.5, z];
    // Two people far apart need a wider view.
    const apart = Math.hypot(a.x - b.x, a.z - b.z);
    // People at opposite ends of the street: from the square, with the whole street in view.
    if (apart > 25) return [5.6, 3.8, 12, 5.2, 1.9, -5];
    if (apart > 4) return [x, y + 2.4 + apart * 0.05, z + Math.min(19, 4 + apart * 0.95), x, y + 1.4, z];
    return [x + 0.5, y + 1.6, z + 4.4, x, y + 1.2, z];
  }
  const p = at(shot.who);
  if (shot.kind === 'follow') return [p.x + 2.4, p.y + 1.85, p.z + 5.6, p.x + 0.5, p.y + 1.15, p.z];
  const near = shot.close ? 2.9 : 3.6;
  if (shot.who === 'dad') return [p.x - 0.15, p.y + 1.6, p.z + (near - 0.1), p.x + 0.45, p.y + 1.6, p.z];
  if (shot.who === 'huddle') return [p.x + 1.1, 1.75, p.z + near, p.x - 0.2, 1.65, p.z];
  return [p.x + 1.05, p.y + 1.65, p.z + near, p.x + 0.4, p.y + 1.6, p.z];
}

/** On a phone: people in the middle, in the upper half, because the panel covers the lower one. */
function tallFrame(shot: Shot): Framing {
  if (shot.kind === 'street') return [0.9, 2.1, 17.4, 0.45, 0.8, 8.1];
  if (shot.kind === 'pair') {
    const a = at(shot.a);
    const b = at(shot.b);
    const x = (a.x + b.x) / 2;
    const y = (a.y + b.y) / 2;
    const z = Math.max(a.z, b.z);
    const apart = Math.hypot(a.x - b.x, a.z - b.z);
    if (apart > 4) return [x, 4.5, 15, x, 1, -5];
    return [x + (shot.b === 'pharmacist' ? 1.5 : 0.4), y + 1.9, z + 8, x, y + 1.05, (a.z + b.z) / 2];
  }
  const p = at(shot.who);
  if (shot.kind === 'follow') return [p.x + 1.4, p.y + 1.9, p.z + 7, p.x + 0.1, p.y + 0.6, p.z];
  return [p.x + 0.35, p.y + 1.7, p.z + (shot.close ? 4.8 : 5.3), p.x + 0.05, p.y + 1.15, p.z];
}

/** Films the story. Drag to look around yourself, and it waits. */
export function Camera({ story, shot, free, onFree }: { story: Story; shot: Shot; free: boolean; onFree: () => void }) {
  const controls = useRef<CameraControlsImpl>(null);
  const aspect = useThree((s) => s.size.width / s.size.height);
  const started = useRef(false);
  const drift = useRef(0);
  /** The shot the camera is on now. */
  const filmed = useRef<Shot | null>(null);
  const look = useMemo(() => new THREE.Vector3(), []);
  const goal = useMemo(() => new THREE.Vector3(), []);
  const buttons = useMemo(
    () => ({
      left: CameraControlsImpl.ACTION.ROTATE,
      middle: CameraControlsImpl.ACTION.DOLLY,
      right: CameraControlsImpl.ACTION.TRUCK,
      wheel: CameraControlsImpl.ACTION.DOLLY,
    }),
    [],
  );

  useFrame((_, delta) => {
    const c = controls.current;
    if (!c || free) {
      filmed.current = null;
      return;
    }
    const [x, y, z, lx, ly, lz] = frame(shot, aspect);
    if (filmed.current !== shot) {
      // Cut across long distances, glide over short ones.
      const far = c.getTarget(look).distanceTo(goal.set(lx, ly, lz)) > 6 && shot.kind !== 'street';
      c.smoothTime = shot.kind === 'street' ? 1.5 : 0.75;
      // After a cut, land just short of the spot and settle in.
      if (!started.current || far) void c.setLookAt(x + (far ? 0.5 : 0), y + (far ? 0.15 : 0), z + (far ? 0.7 : 0), lx, ly, lz, false);
      filmed.current = shot;
      started.current = true;
      drift.current = 0;
    }
    drift.current += Math.min(delta, 0.1);
    // Never perfectly still: the camera breathes a little.
    const sway = Math.sin(drift.current * 0.23);
    const wide = shot.kind !== 'street' ? 0.16 : aspect < 0.9 ? 0.5 : 2.2;
    void c.setLookAt(x + sway * wide, y + Math.sin(drift.current * 0.31) * wide * 0.12, z, lx, ly, lz, true);
  });

  // Stay outside the houses and above the ground when looking around.
  useEffect(() => {
    const c = controls.current;
    if (!c) return;
    c.setBoundary(new THREE.Box3(new THREE.Vector3(-36, 0.6, -10), new THREE.Vector3(36, 4, 11)));
    (window as { __street?: unknown }).__street = import.meta.env.DEV ? { story, controls: c, places: PLACES } : undefined;
  }, [story]);

  return (
    <CameraControls
      ref={controls}
      makeDefault
      mouseButtons={buttons}
      minDistance={1.6}
      maxDistance={24}
      minPolarAngle={0.6}
      maxPolarAngle={1.62}
      minAzimuthAngle={-1.25}
      maxAzimuthAngle={1.25}
      dollySpeed={0.5}
      draggingSmoothTime={0.12}
      onControlStart={onFree}
    />
  );
}
