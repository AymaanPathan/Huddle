import { CameraControls, CameraControlsImpl, useProgress } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Check, MessageSquare, Phone, PhoneIncoming } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { Component, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import * as THREE from 'three';
import { Body, positions } from '../street/Actor.tsx';
import type { Model } from '../street/Actor.tsx';
import type { Glow, Move, Person } from '../street/story.ts';
import type { SpaceView } from './data';
import { COLOR } from './colors';
import { HUDDLE } from './huddle';
import type { HuddleState } from './huddle';
import { chooseModels } from './models';
import type { Kind, PersonState } from './situation';
import { FLOOR, onLot, route, SPOTS, townFor, Way } from './world/layout';
import type { Lot, Point } from './world/layout';
import { Town } from './world/Town';

// The town, live. Everyone sits out on their porch round the plaza where Huddle stands. When
// Huddle rings someone they get up and take out their phone; a line of light joins them to Huddle
// while they talk. Whoever says yes walks round the pavement to the person who needs them, as far
// along the way as the time they gave, and stays there with them. Nothing moves unless a call or a
// text said so, so the town always matches what really happened.

export { HUDDLE } from './huddle';
export type { HuddleState } from './huddle';

interface Props {
  view: SpaceView;
  states: Map<string, PersonState>;
  huddle: HuddleState;
  /** Who is speaking on a call right now, Huddle included. */
  speaking: Set<string>;
  /** The person whose conversation is open. */
  focus: string | null;
  /** Who asked for help in the situation shown. */
  from: string | null;
  /** Someone you clicked: the camera goes to them. */
  chosen: string | null;
  onPerson: (id: string | null) => void;
  onHuddle: () => void;
}


const GLOW: Partial<Record<Kind, Glow>> = { ringing: 'ringing', 'on-call': 'call', there: 'yes', yes: 'yes', coming: 'yes' };

/** How each state looks: where they are, and what they do there. */
function poseOf(kind: Kind | 'huddle' | 'huddle-call', talking: boolean): Pick<Person, 'move' | 'talking' | 'holding'> {
  switch (kind) {
    case 'on-call':
      return { move: 'phone', talking, holding: 'phone' };
    case 'ringing':
      return { move: 'look', talking: false, holding: 'phone' };
    case 'texted':
      return { move: 'listen', talking: false, holding: 'phone' };
    case 'needs':
      return { move: 'shift', talking: false, holding: null };
    case 'yes':
      return { move: 'nod', talking: false, holding: null };
    case 'coming':
      return { move: 'walk', talking: false, holding: null };
    case 'there':
      return { move: 'talk', talking: false, holding: null };
    case 'huddle':
      return { move: talking ? 'talk' : 'idle', talking, holding: null };
    case 'huddle-call':
      return { move: 'phone', talking, holding: 'phone' };
    default:
      return { move: 'sit', talking: false, holding: null };
  }
}

const STANDING = new Set<Kind>(['on-call', 'ringing', 'texted', 'needs', 'yes']);

/** Screen spots for the name tags, filled in by the 3D scene on every frame. */
type Anchors = Map<string, HTMLElement>;

export default function Stage(props: Props) {
  const [anchors] = useState<Anchors>(() => new Map());
  const [free, setFree] = useState(false);
  const [drawn, setDrawn] = useState(false);
  // Sharp on every screen: never below the screen's own pixels.
  const [dpr] = useState(() => Math.min(Math.max(window.devicePixelRatio, 1), 2));
  // Choosing someone always brings the camera back from wherever you dragged it.
  const [seen, setSeen] = useState(props.chosen);
  if (seen !== props.chosen) {
    setSeen(props.chosen);
    if (props.chosen) setFree(false);
  }

  return (
    <div className="street-stage stage">
      <ErrorBoundary fallback={<p className="street-fail">This device can’t show the 3D view. Everything else works.</p>}>
        <Canvas
          className="street-canvas"
          shadows={{ type: THREE.PCFShadowMap }}
          dpr={dpr}
          camera={{ fov: 34, near: 0.5, far: 900, position: [0, 40, 50] }}
          gl={{ antialias: true, powerPreference: 'high-performance', toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 1.05 }}
          onPointerMissed={() => {
            props.onPerson(null);
          }}
        >
          <Suspense fallback={null}>
            <Scene
              {...props}
              anchors={anchors}
              free={free}
              onFree={() => {
                setFree(true);
              }}
              onDrawn={() => {
                setDrawn(true);
              }}
            />
          </Suspense>
        </Canvas>
      </ErrorBoundary>
      <Tags {...props} anchors={anchors} />
      <Loader drawn={drawn} />
      {(free || props.chosen) && (
        <button
          type="button"
          className="street-follow"
          onClick={() => {
            setFree(false);
            props.onPerson(null);
          }}
        >
          See the whole town
        </button>
      )}
    </div>
  );
}

interface SceneProps extends Props {
  anchors: Anchors;
  free: boolean;
  onFree: () => void;
  onDrawn: () => void;
}

const HUB_HEAD = new THREE.Vector3(0, 2.4, 0);
const headAt = ([x, z]: Point): THREE.Vector3 => new THREE.Vector3(x, 1.9, z);

function Scene({ view, states, huddle, speaking, from, chosen, onPerson, onHuddle, anchors, free, onFree, onDrawn }: SceneProps) {
  const frames = useRef(0);
  const point = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera, size }) => {
    if (++frames.current === 5) onDrawn();
    // Name tags follow heads.
    for (const [id, el] of anchors) {
      const at = positions.get(id);
      if (!at) continue;
      const person = people.get(id);
      point.copy(at);
      point.y += person?.move === 'sit' ? 1.6 : 2.05;
      point.project(camera);
      el.style.visibility = point.z > 1 ? 'hidden' : 'visible';
      el.style.transform = `translate3d(${((point.x + 1) / 2) * size.width}px, ${((1 - point.y) / 2) * size.height}px, 0)`;
      el.style.zIndex = String(Math.round((1 - point.z) * 100000));
    }
  });
  const [models] = useState(() => new Map<string, Model>());
  chooseModels(view.members, models);
  const town = useMemo(() => townFor(view.members.length), [view.members.length]);
  const homeOf = new Map<string, Lot>();
  for (const lot of town.lots) {
    const member = lot.member === null ? undefined : view.members[lot.member];
    if (member) homeOf.set(member.id, lot);
  }

  // People are read on every frame, so each keeps one object that is changed in place.
  const [people] = useState(() => new Map<string, Person>());
  const personOf = (id: string, at: Point, facing: number, kind: Kind | 'huddle' | 'huddle-call', talking: boolean): Person => {
    const person = people.get(id) ?? { at, facing, move: 'idle' as Move, path: null, walk: 0, talking: false, holding: null };
    Object.assign(person, { at, facing, path: null }, poseOf(kind, talking));
    people.set(id, person);
    return person;
  };

  // Huddle faces whoever it is on the phone with.
  const talkingTo = view.members.find((m) => states.get(m.id)?.kind === 'on-call' || states.get(m.id)?.kind === 'ringing');
  const talkingLot = talkingTo ? homeOf.get(talkingTo.id) : undefined;
  const huddleFacing = talkingLot ? Math.atan2(talkingLot.at[0], talkingLot.at[1]) : 0;
  const huddlePerson = personOf(HUDDLE, [0, 0.6], huddleFacing, huddle.onCall ? 'huddle-call' : 'huddle', huddle.talking);
  const fromLot = from ? homeOf.get(from) : undefined;

  return (
    <>
      <Town count={view.members.length} />
      <Body
        id={HUDDLE}
        model="huddle"
        home={[0, 0.6]}
        person={() => huddlePerson}
        glow={() => (huddle.onCall ? 'call' : null)}
        pace={() => 1}
        ground={() => 0.24}
        onArrived={() => undefined}
        onClick={onHuddle}
      />

      {view.members.map((member) => {
        const lot = homeOf.get(member.id);
        const state = states.get(member.id);
        if (!lot || !state) return null;
        const model = models.get(member.id) ?? 'marcus';
        const helping = fromLot && member.id !== from && fromLot !== lot;
        const walking = helping && state.kind === 'coming';
        const visiting = helping && state.kind === 'there';
        let at: Point;
        let facing = lot.facing;
        if (visiting) {
          at = onLot(fromLot, ...SPOTS.guest);
          // Turned towards the one they came to help, at their door.
          facing = fromLot.facing - Math.PI * 0.6;
        } else if (STANDING.has(state.kind) || walking) {
          at = onLot(lot, ...SPOTS.stand);
        } else {
          at = onLot(lot, ...SPOTS.seat);
        }
        const kind = walking ? 'coming' : visiting ? 'there' : STANDING.has(state.kind) ? state.kind : state.kind === 'coming' || state.kind === 'there' ? 'yes' : 'free';
        const person = personOf(member.id, at, facing, kind, speaking.has(member.id));
        const way = walking ? new Way(route(lot, fromLot)) : null;
        const share = (): number => progressOf(state);
        return (
          <group key={member.id}>
            <Body
              key={`${member.id}-${model}`}
              id={member.id}
              model={model}
              home={at}
              person={() => {
                if (way) {
                  const { point: p, heading } = way.at(share());
                  person.at = p;
                  person.facing = heading;
                }
                return person;
              }}
              glow={() => GLOW[state.kind] ?? null}
              pace={() => 1}
              ground={() => FLOOR}
              onArrived={() => undefined}
              onClick={() => {
                onPerson(member.id);
              }}
            />
            <Link kind={state.kind} to={headAt(onLot(lot, ...SPOTS.stand))} />
            {way && <Trail way={way} share={share} />}
            {speaking.has(member.id) && <Voice id={member.id} color={COLOR['on-call']} />}
          </group>
        );
      })}
      {speaking.has(HUDDLE) && <Voice id={HUDDLE} color="#f08a4b" />}
      <Camera radius={town.radius} chosen={chosen} free={free} onFree={onFree} />
    </>
  );
}

/** How far along the way someone is, from when they said yes to when they said they would get there. */
function progressOf(state: PersonState): number {
  const start = state.since ? Date.parse(state.since) : null;
  const end = state.eta ? Date.parse(state.eta) : null;
  if (!start || !end) return 0.08;
  return THREE.MathUtils.clamp((Date.now() - start) / Math.max(1, end - start), 0.02, 0.97);
}

type Flow = 'out' | 'both' | 'slow';
/** Only what is happening right now is joined to Huddle, so the picture stays calm. */
const LINK: Partial<Record<Kind, { flow: Flow; strength: number }>> = {
  'on-call': { flow: 'both', strength: 1 },
  ringing: { flow: 'out', strength: 1 },
  texted: { flow: 'slow', strength: 0.75 },
  needs: { flow: 'slow', strength: 0.7 },
};

function Link({ kind, to }: { kind: Kind; to: THREE.Vector3 }) {
  const style = LINK[kind];
  const key = to.toArray().join();
  const curve = useMemo(() => {
    const mid = HUB_HEAD.clone().lerp(to, 0.5);
    mid.y = Math.max(HUB_HEAD.y, to.y) + 3.5;
    return new THREE.QuadraticBezierCurve3(HUB_HEAD.clone(), mid, to.clone());
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps -- `key` is `to`
  return <Glowline curve={curve} color={COLOR[kind]} strength={style?.strength ?? 0} flow={style?.flow ?? 'slow'} width={0.05} />;
}

/** The way someone is walking, on the pavement: drawn as far as they have got, faint beyond. */
function Trail({ way, share }: { way: Way; share: () => number }) {
  const key = way.points.map((p) => p.join()).join('|');
  const curve = useMemo(() => new THREE.CatmullRomCurve3(way.points.map(([x, z]) => new THREE.Vector3(x, 0.09, z)), false, 'centripetal', 0.2), [key]); // eslint-disable-line react-hooks/exhaustive-deps -- `key` is the way
  return (
    <>
      <Glowline curve={curve} color={COLOR.coming} strength={0.7} flow="slow" width={0.11} dashed segments={240} />
      <Glowline curve={curve} color={COLOR.coming} strength={1} flow="slow" width={0.16} progress={share} segments={240} />
    </>
  );
}

/** Rings of sound round someone's head while they speak on a call. */
function Voice({ id, color }: { id: string; color: string }) {
  const group = useRef<THREE.Group>(null);
  const rings = useMemo(
    () =>
      [0, 1, 2].map(() => {
        const material = new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
        return new THREE.Mesh(new THREE.RingGeometry(0.34, 0.4, 40), material);
      }),
    [color],
  );
  useEffect(
    () => () => {
      for (const ring of rings) {
        ring.geometry.dispose();
        (ring.material as THREE.Material).dispose();
      }
    },
    [rings],
  );
  useFrame(({ camera, clock }) => {
    const g = group.current;
    const at = positions.get(id);
    if (!g || !at) return;
    g.position.set(at.x, at.y + 1.62, at.z);
    g.quaternion.copy(camera.quaternion);
    rings.forEach((ring, i) => {
      const t = (clock.elapsedTime * 0.9 + i / 3) % 1;
      ring.scale.setScalar(1 + t * 1.6);
      (ring.material).opacity = (1 - t) * 0.75;
    });
  });
  return (
    <group ref={group} renderOrder={4}>
      {rings.map((ring, i) => (
        <primitive key={i} object={ring} />
      ))}
    </group>
  );
}

interface GlowlineProps {
  curve: THREE.Curve<THREE.Vector3>;
  color: string;
  strength: number;
  flow: Flow;
  width: number;
  dashed?: boolean;
  /** 0 to 1: how much of the line is drawn. */
  progress?: () => number;
  segments?: number;
}

function Glowline({ curve, color, strength, flow, width, dashed = false, progress, segments = 80 }: GlowlineProps) {
  const geometry = useMemo(() => new THREE.TubeGeometry(curve, segments, width, 8), [curve, width, segments]);
  useEffect(
    () => () => {
      geometry.dispose();
    },
    [geometry],
  );
  const [shader] = useState(() => {
    const uniforms = { color: { value: new THREE.Color(color) }, strength: { value: 0 }, time: { value: 0 }, flow: { value: 0 }, dashed: { value: 0 }, drawn: { value: 1 } };
    const material = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms, vertexShader: LINE_VERTEX, fragmentShader: LINE_FRAGMENT });
    material.toneMapped = false;
    return { material, uniforms };
  });
  useEffect(
    () => () => {
      shader.material.dispose();
    },
    [shader],
  );
  const mesh = useRef<THREE.Mesh>(null);
  const target = useMemo(() => new THREE.Color(), []);
  useFrame((_, delta) => {
    const { uniforms } = shader;
    uniforms.time.value += delta;
    target.set(color);
    uniforms.color.value.lerp(target, Math.min(1, delta * 5));
    uniforms.strength.value = THREE.MathUtils.damp(uniforms.strength.value, strength, 4, delta);
    uniforms.flow.value = { out: 1, both: 2, slow: 3 }[flow];
    uniforms.dashed.value = dashed ? 1 : 0;
    uniforms.drawn.value = progress ? progress() : 1;
    if (mesh.current) mesh.current.visible = uniforms.strength.value > 0.01;
  });
  return <mesh ref={mesh} geometry={geometry} material={shader.material} renderOrder={3} />;
}

const LINE_VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const LINE_FRAGMENT = `
  uniform vec3 color; uniform float strength, time, flow, dashed, drawn; varying vec2 vUv;
  void main() {
    float u = vUv.x;
    if (u > drawn) discard;
    if (dashed > 0.5 && fract(u * 40.0) < 0.4) discard;
    float pulse = 0.0;
    if (flow > 0.5 && flow < 1.5) pulse = pow(fract(u * 3.0 - time * 1.4), 6.0);
    if (flow > 1.5 && flow < 2.5) pulse = max(pow(fract(u * 3.0 - time * 1.2), 6.0), pow(fract(-u * 3.0 - time * 1.2 + 0.5), 6.0));
    if (flow > 2.5) pulse = pow(fract(u * 2.0 - time * 0.4), 8.0);
    vec3 c = mix(color, vec3(1.0), pulse * 0.6);
    gl_FragColor = vec4(c, strength * (0.75 + pulse * 0.25));
    #include <colorspace_fragment>
  }`;

const ICON: Partial<Record<Kind, typeof Phone>> = { 'on-call': Phone, ringing: PhoneIncoming, texted: MessageSquare, there: Check, done: Check };

/** Name tags, as plain page elements that the scene moves to the right spot. */
function Tags({ view, states, huddle, speaking, focus, onPerson, onHuddle, anchors }: Props & { anchors: Anchors }) {
  const hold = (id: string) => (el: HTMLElement | null) => {
    if (el) anchors.set(id, el);
    else anchors.delete(id);
  };
  return (
    <div className="stage-tags">
      <div ref={hold(HUDDLE)} className="tag-anchor">
        <Tag name="Huddle" line={huddle.line} quote={huddle.quote} kind={null} isHuddle speaking={speaking.has(HUDDLE)} chosen={false} onClick={onHuddle} />
      </div>
      {view.members.map((member) => {
        const state = states.get(member.id);
        if (!state) return null;
        return (
          <div key={member.id} ref={hold(member.id)} className="tag-anchor">
            <Tag
              name={member.id === view.me ? `${member.name} (you)` : member.name}
              line={state.line}
              quote={state.quote}
              kind={state.kind}
              dim={!state.involved}
              speaking={speaking.has(member.id)}
              chosen={focus === member.id}
              onClick={() => {
                onPerson(member.id);
              }}
            />
          </div>
        );
      })}
    </div>
  );
}

interface TagProps {
  name: string;
  line: string;
  quote: string | null;
  kind: Kind | null;
  isHuddle?: boolean;
  dim?: boolean;
  speaking?: boolean;
  chosen: boolean;
  onClick: () => void;
}

/** Name, where they stand, and what they just said. People who aren't part of it show only their name. */
function Tag({ name, line, quote, kind, isHuddle = false, dim = false, speaking = false, chosen, onClick }: TagProps) {
  const Icon = kind ? ICON[kind] : undefined;
  return (
    <div className={`ptag ${isHuddle ? 'is-huddle' : ''} ${dim ? 'dim' : ''} ${chosen ? 'chosen' : ''} ${speaking ? 'speaking' : ''}`} style={{ '--state': kind ? COLOR[kind] : '#f08a4b' } as React.CSSProperties}>
      <AnimatePresence>
        {quote && !dim && (
          <motion.p
            key={quote}
            className={isHuddle ? 'ptag-says from-huddle' : 'ptag-says'}
            initial={{ opacity: 0, y: 8, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
          >
            “{quote}”
          </motion.p>
        )}
      </AnimatePresence>
      <button type="button" className="ptag-name" onClick={onClick} title={isHuddle ? 'How to reach Huddle' : `See ${name}`}>
        <strong>
          {speaking ? (
            <span className="voice-bars" aria-label="Speaking">
              <i />
              <i />
              <i />
            </span>
          ) : Icon ? (
            <Icon size={12} />
          ) : (
            <i className="dot" />
          )}
          {name}
        </strong>
        {!dim && <span>{line}</span>}
      </button>
    </div>
  );
}

/** The whole town from above, turning slowly. Someone chosen up close, followed as they walk. */
function Camera({ radius, chosen, free, onFree }: { radius: number; chosen: string | null; free: boolean; onFree: () => void }) {
  const controls = useRef<CameraControlsImpl>(null);
  const size = useThree((s) => s.size);
  const turn = useRef(0);
  const started = useRef(false);
  const buttons = useMemo(
    () => ({ left: CameraControlsImpl.ACTION.ROTATE, middle: CameraControlsImpl.ACTION.DOLLY, right: CameraControlsImpl.ACTION.TRUCK, wheel: CameraControlsImpl.ACTION.DOLLY }),
    [],
  );
  useFrame((_, delta) => {
    const c = controls.current;
    if (!c || free) return;
    const at = chosen ? positions.get(chosen) : undefined;
    if (at) {
      // From the plaza side, a little above their head, so their porch and their face are in view.
      const out = Math.hypot(at.x, at.z);
      const [dx, dz] = out > 0.5 ? [at.x / out, at.z / out] : [0, 1];
      void c.setLookAt(at.x - dx * 9, at.y + 5.5, at.z - dz * 9, at.x, at.y + 1, at.z, true);
      return;
    }
    turn.current += Math.min(delta, 0.1) * 0.025;
    const aspect = size.width / size.height;
    const pitch = 0.86;
    const half = THREE.MathUtils.degToRad(17);
    const reach = radius + 3;
    // Far enough that the whole ring fits, across and up and down.
    const distance = Math.max((reach * Math.sin(pitch) + 4) / Math.tan(half), (reach + 2) / (Math.tan(half) * aspect)) * 1.12;
    // Aimed a little towards the camera, so the near porches clear the call card.
    const look: [number, number, number] = [Math.sin(turn.current) * 2, 0, Math.cos(turn.current) * 2];
    const flat = Math.cos(pitch) * distance;
    void c.setLookAt(look[0] + Math.sin(turn.current) * flat, Math.sin(pitch) * distance, look[2] + Math.cos(turn.current) * flat, ...look, started.current);
    started.current = true;
  });
  return (
    <CameraControls
      ref={controls}
      makeDefault
      mouseButtons={buttons}
      smoothTime={0.8}
      minDistance={4}
      maxDistance={radius * 7}
      minPolarAngle={0.15}
      maxPolarAngle={1.35}
      dollySpeed={2.2}
      dollyToCursor
      truckSpeed={2.5}
      azimuthRotateSpeed={0.6}
      polarRotateSpeed={0.6}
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
          <p>Opening the town</p>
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
