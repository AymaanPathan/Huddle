import { CameraControls, CameraControlsImpl, ContactShadows, Environment, Lightformer, PerformanceMonitor, useProgress } from '@react-three/drei';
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
import { chooseModels } from './models';
import type { Kind, PersonState } from './situation';

// Everyone in the space stands in a circle around Huddle. Lines of light on the floor show what is
// really happening: who Huddle is calling or texting, who said no, and who is on the way and how
// far along. People only do what their state says, so the picture always matches the calls.

export const HUDDLE = 'huddle';

export interface HuddleState {
  line: string;
  quote: string | null;
  talking: boolean;
}

interface Props {
  view: SpaceView;
  states: Map<string, PersonState>;
  huddle: HuddleState;
  /** The person whose conversation is open. */
  focus: string | null;
  /** Who asked for help in the situation shown. */
  from: string | null;
  onPerson: (id: string | null) => void;
  onHuddle: () => void;
}

export const COLOR: Record<Kind, string> = {
  needs: '#e5484d',
  'on-call': '#ff8a3d',
  ringing: '#ff8a3d',
  texted: '#e9a23b',
  coming: '#22b07d',
  there: '#16935f',
  yes: '#22b07d',
  done: '#16935f',
  no: '#c0574f',
  silent: '#a19a90',
  next: '#7d86f0',
  free: '#cfc6b8',
  busy: '#cfc6b8',
  invited: '#cfc6b8',
};

const GLOW: Partial<Record<Kind, Glow>> = { ringing: 'ringing', 'on-call': 'call', coming: 'yes', there: 'yes', yes: 'yes' };
const PEDESTAL = 0.07;
const groundAt = (): number => PEDESTAL;
const HUDDLE_AT: [number, number] = [0, 0.6];

interface Seat {
  at: [number, number];
  facing: number;
}

/** An arc behind Huddle, wide enough that nobody hides anybody. */
function seats(count: number): { list: Seat[]; radius: number; width: number } {
  const radius = Math.max(4.4, 0.9 * count + 1.4);
  const half = count <= 1 ? 0 : Math.min(Math.PI * 0.62, ((count - 1) * 2.25) / radius / 2);
  const list = Array.from({ length: count }, (_, i) => {
    const a = count <= 1 ? 0 : -half + (2 * half * i) / (count - 1);
    return { at: [Math.sin(a) * radius, -Math.cos(a) * radius] as [number, number], facing: -a * 0.75 };
  });
  return { list, radius, width: Math.sin(half) * radius };
}

function poseOf(kind: Kind | 'huddle', talking: boolean): Pick<Person, 'move' | 'talking' | 'holding'> {
  switch (kind) {
    case 'on-call':
      return { move: 'phone', talking, holding: 'phone' };
    case 'ringing':
      return { move: 'look', talking: false, holding: 'phone' };
    case 'texted':
      return { move: 'look', talking: false, holding: 'phone' };
    case 'there':
      return { move: 'talk', talking: false, holding: null };
    case 'no':
    case 'silent':
      return { move: 'shift', talking: false, holding: null };
    case 'huddle':
      return { move: talking ? 'talk' : 'idle', talking, holding: null };
    default:
      return { move: 'idle', talking: false, holding: null };
  }
}

/** Screen spots for the name tags, filled in by the 3D scene on every frame. */
type Anchors = Map<string, HTMLElement>;
/** Where each journey's moving dot is, for its time chip. */
const dots = new Map<string, THREE.Vector3>();

export default function Stage(props: Props) {
  const [anchors] = useState<Anchors>(() => new Map());
  const [free, setFree] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const [dpr, setDpr] = useState(() => Math.min(window.devicePixelRatio, 1.75));

  return (
    <div className="street-stage stage">
      <ErrorBoundary fallback={<p className="street-fail">This device can’t show the 3D view. Everything else works.</p>}>
        <Canvas
          className="street-canvas"
          dpr={dpr}
          camera={{ fov: 34, near: 0.1, far: 200, position: [0, 7, 18] }}
          gl={{ antialias: true, powerPreference: 'high-performance', toneMapping: THREE.AgXToneMapping, toneMappingExposure: 1.1 }}
          onPointerMissed={(e) => {
            if (e.target instanceof Element && e.target.closest('.ptag-name')) return;
            props.onPerson(null);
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
      {free && (
        <button
          type="button"
          className="street-follow"
          onClick={() => {
            setFree(false);
          }}
        >
          See everyone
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

function Scene({ view, states, huddle, from, onPerson, onHuddle, anchors, free, onFree, onDrawn }: SceneProps) {
  const frames = useRef(0);
  const point = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera, size }) => {
    if (++frames.current === 5) onDrawn();
    // Name tags follow heads, and time chips follow their dot.
    for (const [id, el] of anchors) {
      const eta = id.startsWith('eta:');
      const at = eta ? dots.get(id.slice(4)) : positions.get(id);
      if (!at) continue;
      point.copy(at);
      if (!eta) point.y += 2.08;
      else point.y += 0.38;
      point.project(camera);
      const hidden = point.z > 1;
      el.style.visibility = hidden ? 'hidden' : 'visible';
      el.style.transform = `translate3d(${((point.x + 1) / 2) * size.width}px, ${((1 - point.y) / 2) * size.height}px, 0)`;
      el.style.zIndex = String(Math.round((1 - point.z) * 10000));
    }
  });
  const [models] = useState(() => new Map<string, Model>());
  chooseModels(view.members, models);
  const { list, radius, width } = seats(view.members.length);
  const at = new Map(view.members.map((m, i) => [m.id, list[i] ?? { at: [0, -radius] as [number, number], facing: 0 }]));

  // People are read on every frame, so each keeps one object that is changed in place.
  const [people] = useState(() => new Map<string, Person>());
  const personOf = (id: string, seat: Seat, kind: Kind | 'huddle', talking: boolean): Person => {
    const person = people.get(id) ?? { at: seat.at, facing: seat.facing, move: 'idle' as Move, path: null, walk: 0, talking: false, holding: null };
    Object.assign(person, { at: seat.at, facing: seat.facing, path: null }, poseOf(kind, talking));
    people.set(id, person);
    return person;
  };

  const huddleSeat: Seat = { at: HUDDLE_AT, facing: 0 };
  const huddlePerson = personOf(HUDDLE, huddleSeat, 'huddle', huddle.talking);
  const fromSeat = from ? at.get(from) : undefined;

  return (
    <>
      <color attach="background" args={['#f1ebe2']} />
      <fog attach="fog" args={['#f1ebe2', 26, 70]} />
      <Lights />
      <Floor radius={radius} />
      <ContactShadows position={[0, 0.002, -radius * 0.4]} opacity={0.42} scale={radius * 3.2} blur={2.6} far={3} resolution={1024} color="#5b4a36" />

      <Pedestal at={HUDDLE_AT} color="#f08a4b" big lit />
      <Body
        id={HUDDLE}
        model="huddle"
        home={HUDDLE_AT}
        person={() => huddlePerson}
        glow={() => (huddle.talking ? 'call' : null)}
        pace={() => 1}
        ground={groundAt}
        onArrived={() => undefined}
        onClick={onHuddle}
      />

      {view.members.map((member) => {
        const seat = at.get(member.id);
        const state = states.get(member.id);
        if (!seat || !state) return null;
        const person = personOf(member.id, seat, state.kind, state.kind === 'on-call');
        const model = models.get(member.id) ?? 'marcus';
        const open = () => {
          onPerson(member.id);
        };
        return (
          <group key={member.id}>
            <Pedestal at={seat.at} color={COLOR[state.kind]} lit={state.involved && state.kind !== 'free' && state.kind !== 'busy'} pulse={state.kind === 'ringing' || state.kind === 'needs'} />
            <Body
              key={`${member.id}-${model}`}
              id={member.id}
              model={model}
              home={seat.at}
              person={() => person}
              glow={() => GLOW[state.kind] ?? null}
              pace={() => 1}
              ground={groundAt}
              onArrived={() => undefined}
              onClick={open}
            />
            <Link kind={state.kind} from={HUDDLE_AT} to={seat.at} />
            {fromSeat && member.id !== from && (state.kind === 'coming' || state.kind === 'there' || state.kind === 'yes') && (
              <Journey id={member.id} from={seat.at} to={fromSeat.at} state={state} />
            )}
          </group>
        );
      })}
      <Camera radius={radius} width={width} free={free} onFree={onFree} />
    </>
  );
}

function Lights() {
  return (
    <>
      <hemisphereLight args={['#fff5e8', '#e2d6c4', 1.5]} />
      <directionalLight position={[3, 8, 10]} intensity={2.6} color="#fff1df" />
      <directionalLight position={[-8, 5, -6]} intensity={0.7} color="#dfe8ff" />
      <Environment resolution={128}>
        <Lightformer form="rect" intensity={2.2} color="#fff4e6" position={[0, 6, 8]} scale={[14, 6, 1]} />
        <Lightformer form="rect" intensity={1.1} color="#e7eeff" position={[-9, 4, -4]} rotation-y={Math.PI / 2} scale={[10, 5, 1]} />
        <Lightformer form="ring" intensity={1.4} color="#ffd9b8" position={[8, 3, 2]} scale={3} />
      </Environment>
    </>
  );
}

/** A soft floor that fades into the background, with the circle everyone stands on. */
function Floor({ radius }: { radius: number }) {
  const uniforms = useMemo(() => ({ radius: { value: radius } }), [radius]);
  return (
    <>
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[80, 96]} />
        <meshStandardMaterial color="#ebe3d7" roughness={1} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position-y={0.003}>
        <planeGeometry args={[radius * 3, radius * 3]} />
        <shaderMaterial
          transparent
          depthWrite={false}
          uniforms={uniforms}
          vertexShader="varying vec2 p; void main() { p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }"
          fragmentShader={`
            uniform float radius; varying vec2 p;
            void main() {
              float r = length(p);
              float disc = smoothstep(radius + 2.4, radius + 1.2, r) * 0.55;
              float edge = smoothstep(0.03, 0.0, abs(r - radius)) * 0.35;
              float inner = smoothstep(0.02, 0.0, abs(r - 2.2)) * 0.25;
              vec3 color = mix(vec3(0.97, 0.95, 0.91), vec3(0.83, 0.77, 0.69), edge + inner);
              gl_FragColor = vec4(color, max(disc, edge + inner));
              #include <colorspace_fragment>
            }`}
        />
      </mesh>
    </>
  );
}

/** What each person stands on. Its ring has the colour of where they stand. */
function Pedestal({ at, color, lit = false, pulse = false, big = false }: { at: readonly [number, number]; color: string; lit?: boolean; pulse?: boolean; big?: boolean }) {
  const ring = useRef<THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>>(null);
  const target = useMemo(() => new THREE.Color(), []);
  const size = big ? 0.85 : 0.62;
  useFrame(({ clock }, delta) => {
    const material = ring.current?.material;
    if (!material) return;
    target.set(color);
    material.color.lerp(target, Math.min(1, delta * 4));
    const wave = pulse ? 0.55 + 0.45 * Math.sin(clock.elapsedTime * 5) : 1;
    material.opacity = THREE.MathUtils.damp(material.opacity, (lit ? 0.95 : 0.35) * wave, 6, delta);
  });
  return (
    <group position={[at[0], 0, at[1]]}>
      <mesh position-y={PEDESTAL / 2} castShadow receiveShadow>
        <cylinderGeometry args={[size, size + 0.04, PEDESTAL, 64]} />
        <meshStandardMaterial color="#fbf8f3" roughness={0.55} />
      </mesh>
      <mesh ref={ring} rotation-x={-Math.PI / 2} position-y={0.004}>
        <ringGeometry args={[size + 0.08, size + 0.2, 64]} />
        <meshBasicMaterial color={color} transparent opacity={0} depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  );
}

type Flow = 'none' | 'out' | 'both' | 'slow';
const LINK: Partial<Record<Kind, { flow: Flow; strength: number }>> = {
  'on-call': { flow: 'both', strength: 1 },
  ringing: { flow: 'out', strength: 1 },
  texted: { flow: 'slow', strength: 0.8 },
  needs: { flow: 'none', strength: 0.55 },
  coming: { flow: 'none', strength: 0.45 },
  there: { flow: 'none', strength: 0.45 },
  yes: { flow: 'none', strength: 0.5 },
  no: { flow: 'none', strength: 0.3 },
  silent: { flow: 'none', strength: 0.25 },
  next: { flow: 'none', strength: 0.22 },
};

/** A line of light on the floor from Huddle to someone, while Huddle is in touch with them. */
function Link({ kind, from, to }: { kind: Kind; from: readonly [number, number]; to: readonly [number, number] }) {
  const style = LINK[kind];
  return <Arc from={from} to={to} color={COLOR[kind]} strength={style?.strength ?? 0} flow={style?.flow ?? 'none'} lift={0.35} dashed={kind === 'next' || kind === 'silent'} />;
}

interface ArcProps {
  from: readonly [number, number];
  to: readonly [number, number];
  color: string;
  strength: number;
  flow: Flow;
  lift: number;
  dashed?: boolean;
  /** 0 to 1: how much of the line is drawn, for a journey. */
  progress?: () => number;
  width?: number;
}

function Arc({ from, to, color, strength, flow, lift, dashed = false, progress, width = 0.035 }: ArcProps) {
  const [fx, fz] = from;
  const [tx, tz] = to;
  const curve = useMemo(() => {
    const a = new THREE.Vector3(fx, 0.06, fz);
    const b = new THREE.Vector3(tx, 0.06, tz);
    // Stop at the edge of each pedestal.
    const dir = b.clone().sub(a).normalize();
    a.addScaledVector(dir, 0.9);
    b.addScaledVector(dir, -0.85);
    const mid = a.clone().lerp(b, 0.5);
    mid.y = lift + a.distanceTo(b) * 0.06;
    return new THREE.QuadraticBezierCurve3(a, mid, b);
  }, [fx, fz, tx, tz, lift]);
  const geometry = useMemo(() => new THREE.TubeGeometry(curve, 64, width, 8), [curve, width]);
  useEffect(
    () => () => {
      geometry.dispose();
    },
    [geometry],
  );
  const [shader] = useState(() => {
    const uniforms = { color: { value: new THREE.Color() }, strength: { value: 0 }, time: { value: 0 }, flow: { value: 0 }, dashed: { value: 0 }, drawn: { value: 1 } };
    const material = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms, vertexShader: ARC_VERTEX, fragmentShader: ARC_FRAGMENT });
    material.toneMapped = false;
    return { material, uniforms };
  });
  useEffect(
    () => () => {
      shader.material.dispose();
    },
    [shader],
  );
  const target = useMemo(() => new THREE.Color(), []);
  useFrame((_, delta) => {
    const { uniforms } = shader;
    uniforms.time.value += delta;
    target.set(color);
    uniforms.color.value.lerp(target, Math.min(1, delta * 5));
    uniforms.strength.value = THREE.MathUtils.damp(uniforms.strength.value, strength, 4, delta);
    uniforms.flow.value = { none: 0, out: 1, both: 2, slow: 3 }[flow];
    uniforms.dashed.value = dashed ? 1 : 0;
    uniforms.drawn.value = progress ? progress() : 1;
  });
  return <mesh geometry={geometry} material={shader.material} renderOrder={3} visible={strength > 0} />;
}

const ARC_VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const ARC_FRAGMENT = `
  uniform vec3 color; uniform float strength, time, flow, dashed, drawn; varying vec2 vUv;
  void main() {
    float u = vUv.x;
    float a = strength;
    if (dashed > 0.5) a *= step(0.45, fract(u * 18.0));
    float pulse = 0.0;
    if (flow > 0.5 && flow < 1.5) pulse = pow(fract(u * 3.0 - time * 1.4), 6.0);
    if (flow > 1.5 && flow < 2.5) pulse = max(pow(fract(u * 3.0 - time * 1.2), 6.0), pow(fract(-u * 3.0 - time * 1.2 + 0.5), 6.0));
    if (flow > 2.5) pulse = pow(fract(u * 2.0 - time * 0.45), 8.0);
    float shown = 1.0 - step(drawn, u);
    vec3 c = color * (0.85 + pulse * 1.6);
    gl_FragColor = vec4(c, a * (0.75 + pulse) * shown);
    #include <colorspace_fragment>
  }`;

/** From a helper to the person who needs them: the line fills in as their time to get there passes. */
function Journey({ id, from, to, state }: { id: string; from: readonly [number, number]; to: readonly [number, number]; state: PersonState }) {
  const done = state.kind === 'there';
  const start = state.since ? Date.parse(state.since) : null;
  const end = state.eta ? Date.parse(state.eta) : null;
  const progress = (): number => {
    if (done) return 1;
    if (!end || !start) return 0.08;
    return THREE.MathUtils.clamp((Date.now() - start) / Math.max(1, end - start), 0.04, 0.97);
  };
  const marker = useRef<THREE.Group>(null);
  const curve = useMemo(() => {
    const a = new THREE.Vector3(from[0], 0.06, from[1]);
    const b = new THREE.Vector3(to[0], 0.06, to[1]);
    const dir = b.clone().sub(a).normalize();
    a.addScaledVector(dir, 0.9);
    b.addScaledVector(dir, -0.85);
    const mid = a.clone().lerp(b, 0.5);
    mid.y = 1.2 + a.distanceTo(b) * 0.06;
    return new THREE.QuadraticBezierCurve3(a, mid, b);
  }, [from, to]);
  useFrame(() => {
    const at = curve.getPoint(progress());
    marker.current?.position.copy(at);
    dots.set(id, at);
  });
  useEffect(
    () => () => {
      dots.delete(id);
    },
    [id],
  );
  return (
    <>
      <Arc from={from} to={to} color={COLOR.coming} strength={0.22} flow="none" lift={1.2} dashed />
      <Arc from={from} to={to} color={done ? COLOR.there : COLOR.coming} strength={1} flow="none" lift={1.2} progress={progress} width={0.05} />
      <group ref={marker}>
        <mesh>
          <sphereGeometry args={[0.12, 24, 16]} />
          <meshBasicMaterial color={done ? COLOR.there : COLOR.coming} toneMapped={false} />
        </mesh>
      </group>
    </>
  );
}

const ICON: Partial<Record<Kind, typeof Phone>> = { 'on-call': Phone, ringing: PhoneIncoming, texted: MessageSquare, there: Check, done: Check };

interface TagProps {
  name: string;
  line: string;
  quote: string | null;
  kind: Kind | null;
  isHuddle?: boolean;
  dim?: boolean;
  chosen: boolean;
  onClick: () => void;
}

/** Name tags and time chips, as plain page elements that the scene moves to the right spot. */
function Tags({ view, states, huddle, focus, from, onPerson, onHuddle, anchors }: Props & { anchors: Anchors }) {
  const hold = (id: string) => (el: HTMLElement | null) => {
    if (el) anchors.set(id, el);
    else anchors.delete(id);
  };
  return (
    <div className="stage-tags">
      <div ref={hold(HUDDLE)} className="tag-anchor">
        <Tag name="Huddle" line={huddle.line} quote={huddle.quote} kind={null} isHuddle chosen={false} onClick={onHuddle} />
      </div>
      {view.members.map((member) => {
        const state = states.get(member.id);
        if (!state) return null;
        const coming = from && member.id !== from && state.kind === 'coming' && state.eta;
        return (
          <div key={member.id}>
            <div ref={hold(member.id)} className="tag-anchor">
              <Tag
                name={member.id === view.me ? `${member.name} (you)` : member.name}
                line={state.line}
                quote={state.quote}
                kind={state.kind}
                dim={!state.involved}
                chosen={focus === member.id}
                onClick={() => {
                  onPerson(member.id);
                }}
              />
            </div>
            {coming && (
              <div ref={hold(`eta:${member.id}`)} className="tag-anchor eta">
                <span className="eta-chip">{state.line.replace(/^On the way · /, '')}</span>
              </div>
            )}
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
  chosen: boolean;
  onClick: () => void;
}

/** Name, where they stand, and what they just said. */
function Tag({ name, line, quote, kind, isHuddle = false, dim = false, chosen, onClick }: TagProps) {
  const Icon = kind ? ICON[kind] : undefined;
  return (
    <div className={`ptag ${isHuddle ? 'is-huddle' : ''} ${dim ? 'dim' : ''} ${chosen ? 'chosen' : ''}`} style={{ '--state': kind ? COLOR[kind] : '#f08a4b' } as React.CSSProperties}>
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
      <button type="button" className="ptag-name" onClick={onClick} title={isHuddle ? 'Talk to Huddle' : `See ${name}`}>
        <strong>
          {Icon ? <Icon size={12} /> : <i className="dot" />}
          {name}
        </strong>
        <span>{line}</span>
      </button>
    </div>
  );
}

/** Everyone in view, from a little above, with a slow sway so it feels alive. */
function Camera({ radius, width, free, onFree }: { radius: number; width: number; free: boolean; onFree: () => void }) {
  const controls = useRef<CameraControlsImpl>(null);
  const size = useThree((s) => s.size);
  const time = useRef(0);
  const started = useRef(false);
  const buttons = useMemo(
    () => ({ left: CameraControlsImpl.ACTION.ROTATE, middle: CameraControlsImpl.ACTION.DOLLY, right: CameraControlsImpl.ACTION.TRUCK, wheel: CameraControlsImpl.ACTION.DOLLY }),
    [],
  );
  useFrame((_, delta) => {
    const c = controls.current;
    if (!c || free) return;
    time.current += Math.min(delta, 0.1);
    const aspect = size.width / size.height;
    const tall = aspect < 0.9;
    // Wide enough for the whole arc, with room for the name tags above.
    const half = THREE.MathUtils.degToRad(17);
    // Wide enough for the whole arc and its name tags, and no further.
    const fit = (width + 1.9) / (Math.tan(half) * aspect);
    const distance = Math.max(tall ? 13 : 9.5, fit, 3.4 / Math.tan(half));
    const pitch = tall ? 0.5 : 0.3;
    const turn = Math.sin(time.current * 0.06) * 0.08;
    const look: [number, number, number] = [0, 1.05, (HUDDLE_AT[1] - radius) / 2];
    const x = look[0] + Math.sin(turn) * Math.cos(pitch) * distance;
    const y = look[1] + Math.sin(pitch) * distance;
    const z = look[2] + Math.cos(turn) * Math.cos(pitch) * distance;
    void c.setLookAt(x, y, z, ...look, started.current);
    started.current = true;
  });
  return (
    <CameraControls
      ref={controls}
      makeDefault
      mouseButtons={buttons}
      smoothTime={1.2}
      minDistance={3}
      maxDistance={radius * 6}
      minPolarAngle={0.2}
      maxPolarAngle={1.45}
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
          <p>Getting everyone together</p>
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

