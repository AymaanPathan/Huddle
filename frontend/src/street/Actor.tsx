import { useGLTF } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import type { ReactNode } from 'react';
import * as THREE from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { PEOPLE } from './story.ts';
import type { Glow, Move, Person, PersonId, Story } from './story.ts';
import { groundAt } from './town.ts';

// One person: a real body with motion-captured moves, a face that blinks and
// speaks, and feet that match the ground as they walk.

/** The clip for each move, per body. Where a body has no own clip it borrows one. */
const CLIPS: Record<'m' | 'f', Record<Move, string>> = {
  m: { idle: 'm_idle', look: 'm_look', shift: 'm_shift', walk: 'm_walk', phone: 'm_phone', listen: 'm_phone_listen', talk: 'm_talk', nod: 'm_nod', sit: 'm_sit', give: 'm_give', wave: 'm_wave', bag: 'm_bag' },
  f: { idle: 'f_idle', look: 'f_look', shift: 'f_shift', walk: 'f_walk', phone: 'm_phone', listen: 'm_phone_listen', talk: 'f_talk', nod: 'f_nod', sit: 'm_sit', give: 'f_give', wave: 'f_wave', bag: 'm_bag' },
};
/** Metres per second at which the feet don't slide, and hip height in the clips. */
const STRIDE = { m: 1.41, f: 1.3 };
const HIPS = { m: 89.5, f: 92.3 };
const PACE = 1.12;

const GLOW: Record<Exclude<Glow, null>, THREE.Color> = {
  ringing: new THREE.Color(1, 0.42, 0.1),
  call: new THREE.Color(1, 0.62, 0.25),
  yes: new THREE.Color(0.25, 0.95, 0.45),
  no: new THREE.Color(0.95, 0.2, 0.18),
};

type Morphs = THREE.SkinnedMesh & { morphTargetInfluences: number[]; morphTargetDictionary: Record<string, number> };

/** Lets the camera and labels find people. */
export const positions = new Map<string, THREE.Vector3>();

/** The models in public/world, and the body their moves are made for. */
export const MODELS = { huddle: 'f', dad: 'm', mia: 'f', marcus: 'm', kenji: 'm', pharmacist: 'f' } as const;
export type Model = keyof typeof MODELS;

/** One person in the simulated story. */
export function Actor({ id, story, children }: { id: PersonId; story: Story; children?: ReactNode }) {
  return (
    <Body
      id={id}
      model={id}
      home={PEOPLE[id].home}
      indoors={id === 'pharmacist'}
      person={() => story.people[id]}
      glow={() => story.view.glow[id] ?? null}
      pace={() => (story.paused ? 0 : story.speed)}
      onArrived={() => {
        story.arrived(id);
      }}
    >
      {children}
    </Body>
  );
}

interface BodyProps {
  /** Unique in the scene: the camera finds people by it. */
  id: string;
  model: Model;
  home: readonly [number, number];
  indoors?: boolean;
  /** Read on every frame, so it can be changed in place. */
  person: () => Person;
  glow: () => Glow;
  /** 0 pauses, 2 is double speed. */
  pace: () => number;
  onArrived: () => void;
  onClick?: () => void;
  /** Height of the ground under someone's feet. */
  ground?: (x: number, z: number) => number;
  children?: ReactNode;
}

/** Any person: whoever drives `person` decides where they go and what they do. */
export function Body({ id, model, home, indoors = false, person: personOf, glow: glowOf, pace: paceOf, onArrived, onClick, ground = groundAt, children }: BodyProps) {
  const body = MODELS[model];
  const { scene: original } = useGLTF(`/world/${model}.glb`);
  // The same model can stand in the street more than once.
  const scene = useMemo(() => clone(original), [original]);
  const moves = useGLTF('/world/moves.glb');
  const root = useRef<THREE.Group>(null);
  const label = useRef<THREE.Group>(null);

  const parts = useMemo(() => {
    const faces: Morphs[] = [];
    const rim = { value: new THREE.Color(0, 0, 0) };
    scene.traverse((node) => {
      if (!(node instanceof THREE.SkinnedMesh)) return;
      const mesh = node as THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      const material = mesh.material.clone();
      mesh.material = material;
      // Under the shop's roof there is far less sky.
      material.envMapIntensity = indoors ? 0.5 : 0.8;
      if (material.alphaTest > 0) material.alphaToCoverage = true;
      if (material.map) material.map.anisotropy = 4;
      material.onBeforeCompile = (shader) => {
        shader.uniforms.rim = rim;
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform vec3 rim;')
          .replace('#include <opaque_fragment>', 'outgoingLight += rim * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.6);\n#include <opaque_fragment>');
      };
      material.customProgramCacheKey = () => 'person';
      if (mesh.morphTargetDictionary) faces.push(mesh as unknown as Morphs);
    });
    const hip = scene.getObjectByName('Bip01');
    const hand = scene.getObjectByName('Bip01_R_Hand');
    const head = scene.getObjectByName('Bip01_Head');
    return { faces, rim, hip: hip?.position.y ?? 90, hand, head };
  }, [scene, indoors]);

  // Borrowed moves are fitted to this person's height, so the feet touch the ground.
  const { actions, mixer } = useMemo(() => {
    const player = new THREE.AnimationMixer(scene);
    const wanted = new Set(Object.values(CLIPS[body]));
    const entries = moves.animations
      .filter((clip) => wanted.has(clip.name))
      .map((clip) => {
        const scale = parts.hip / (clip.name.startsWith('f_') ? HIPS.f : HIPS.m);
        const fitted = clip.clone();
        fitted.tracks = fitted.tracks.filter((t) => !t.name.startsWith('MotionExtraction'));
        for (const track of fitted.tracks) if (track.name.endsWith('.position')) track.values = track.values.map((v) => v * scale);
        return [clip.name, player.clipAction(fitted)] as const;
      });
    return { mixer: player, actions: Object.fromEntries(entries) };
  }, [scene, moves.animations, parts.hip, body]);

  const props = useMemo(() => makeProps(), []);
  useEffect(() => {
    const { hand } = parts;
    hand?.add(props.phone, props.bag);
    return () => {
      hand?.remove(props.phone, props.bag);
    };
  }, [parts, props]);

  const live = useRef({ move: null as Move | null, walk: -1, curve: null as THREE.CatmullRomCurve3 | null, total: 0, gone: 0, pace: 0, blink: 1 + (id.length % 4), time: id.length * 7.3 + id.charCodeAt(0), mouth: 0 });

  useFrame((_, raw) => {
    const group = root.current;
    if (!group) return;
    const person = personOf();
    const s = live.current;
    const delta = Math.min(raw, 0.1);
    const step = delta * paceOf();
    s.time += step;

    // Walking along the path
    if (person.walk !== s.walk) {
      s.walk = person.walk;
      s.gone = 0;
      s.curve = person.path ? new THREE.CatmullRomCurve3(person.path.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal') : null;
      s.total = s.curve?.getLength() ?? 0;
      if (!s.curve) group.position.set(person.at[0], ground(...person.at), person.at[1]);
    }
    let facing = person.facing;
    if (s.curve && person.path) {
      // Ease in and out of the walk.
      const want = Math.min(PACE * STRIDE[body], 0.35 + (s.total - s.gone) * 1.6);
      s.pace += (want - s.pace) * Math.min(1, step * 5);
      s.gone = Math.min(s.total, s.gone + s.pace * step);
      const t = s.total > 0 ? s.gone / s.total : 1;
      const at = s.curve.getPointAt(t);
      const ahead = s.curve.getTangentAt(Math.min(1, t + 0.15 / Math.max(s.total, 0.15)));
      facing = Math.atan2(ahead.x, ahead.z);
      group.position.x = at.x;
      group.position.z = at.z;
      const walking = actions[CLIPS[body].walk];
      if (walking) walking.timeScale = s.pace / STRIDE[body];
      if (t >= 1) {
        s.curve = null;
        s.pace = 0;
        onArrived();
      }
    } else {
      const [x0, z0] = [group.position.x, group.position.z];
      group.position.x = THREE.MathUtils.damp(group.position.x, person.at[0], 5, delta);
      group.position.z = THREE.MathUtils.damp(group.position.z, person.at[1], 5, delta);
      // Moved from outside at their own pace: the steps keep up with how fast they really go.
      const walking = person.move === 'walk' ? actions[CLIPS[body].walk] : undefined;
      if (walking && delta > 0) {
        const speed = Math.hypot(group.position.x - x0, group.position.z - z0) / delta;
        s.pace += (speed - s.pace) * Math.min(1, delta * 4);
        walking.timeScale = THREE.MathUtils.clamp(s.pace / STRIDE[body], 0.3, 1.3);
      }
    }
    group.position.y = THREE.MathUtils.damp(group.position.y, ground(group.position.x, group.position.z), 14, delta);
    const turn = Math.atan2(Math.sin(facing - group.rotation.y), Math.cos(facing - group.rotation.y));
    group.rotation.y += turn * Math.min(1, step * 6);
    positions.set(id, (positions.get(id) ?? new THREE.Vector3()).copy(group.position));

    // Blend into the next move
    if (person.move !== s.move) {
      const next = actions[CLIPS[body][person.move]];
      const before = s.move ? actions[CLIPS[body][s.move]] : undefined;
      if (next && next !== before) {
        const once = person.move === 'give' || person.move === 'wave';
        next.reset();
        next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
        next.clampWhenFinished = once;
        if (!once) next.time = Math.random() * next.getClip().duration * (person.move === 'walk' ? 0 : 0.6);
        next.setEffectiveWeight(1).play();
        if (before) next.crossFadeFrom(before, s.move === 'sit' || person.move === 'sit' ? 0.8 : 0.4, false);
      }
      s.move = person.move;
    }

    mixer.update(step);

    // Face: blinks, and a mouth that opens and closes in syllables
    s.blink -= step;
    if (s.blink < -0.16) s.blink = 1.6 + Math.random() * 3.6;
    const lids = s.blink < 0 ? Math.sin((-s.blink / 0.16) * Math.PI) : 0;
    s.mouth = THREE.MathUtils.damp(s.mouth, person.talking ? 1 : 0, 12, delta);
    const beat = Math.max(0, Math.sin(s.time * 15) * 0.6 + Math.sin(s.time * 9.3 + 1) * 0.5) * s.mouth;
    for (const face of parts.faces) {
      const set = (name: string, value: number): void => {
        const index = face.morphTargetDictionary[name];
        if (index !== undefined) face.morphTargetInfluences[index] = value;
      };
      set('blink', lids);
      set('jaw', beat * 0.28);
      set('aa', beat * 0.5 * (0.5 + 0.5 * Math.sin(s.time * 4.1)));
      set('oh', beat * 0.6 * (0.5 + 0.5 * Math.sin(s.time * 5.3 + 2)));
      set('ee', s.mouth * 0.25 * (0.5 + 0.5 * Math.sin(s.time * 6.7 + 4)));
      set('smile', model === 'huddle' ? 0.28 : 0.16);
      set('brow', s.mouth * 0.3 * (0.5 + 0.5 * Math.sin(s.time * 1.3)));
    }

    props.phone.visible = person.holding === 'phone';
    props.bag.visible = person.holding === 'bag';

    // The soft light on someone Huddle is talking to
    const glow = glowOf();
    const pulse = glow === 'ringing' ? 0.55 + 0.45 * Math.sin(s.time * 7) : glow === 'call' ? 0.5 : 0.4;
    const { value } = parts.rim;
    const target = glow ? GLOW[glow] : null;
    const k = Math.min(1, delta * 6);
    value.r += ((target?.r ?? 0) * pulse - value.r) * k;
    value.g += ((target?.g ?? 0) * pulse - value.g) * k;
    value.b += ((target?.b ?? 0) * pulse - value.b) * k;

    // The label stays above the head, also when sitting down.
    if (label.current) {
      const height = person.move === 'sit' ? 1.55 : 2.02;
      label.current.position.set(group.position.x, THREE.MathUtils.damp(label.current.position.y, group.position.y + height, 6, delta), group.position.z);
    }
  });

  const start = home;
  return (
    <>
      <group
        ref={root}
        position={[start[0], ground(...start), start[1]]}
        onClick={
          onClick &&
          ((e) => {
            e.stopPropagation();
            onClick();
          })
        }
        onPointerOver={onClick && (() => (document.body.style.cursor = 'pointer'))}
        onPointerOut={onClick && (() => (document.body.style.cursor = ''))}
      >
        <primitive object={scene} />
        <GroundGlow glowOf={glowOf} />
      </group>
      <group ref={label} position={[start[0], 2, start[1]]}>
        {children}
      </group>
    </>
  );
}

/** A quiet ring of light at someone's feet while their phone rings. */
function GroundGlow({ glowOf }: { glowOf: () => Glow }) {
  const mesh = useRef<THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>>(null);
  const uniforms = useMemo(() => ({ color: { value: new THREE.Color() }, strength: { value: 0 }, time: { value: 0 }, ringing: { value: 0 } }), []);
  useFrame((_, delta) => {
    const glow = glowOf();
    uniforms.time.value += delta;
    if (glow) uniforms.color.value.lerp(GLOW[glow], Math.min(1, delta * 8));
    uniforms.strength.value = THREE.MathUtils.damp(uniforms.strength.value, glow ? 1 : 0, 5, delta);
    uniforms.ringing.value = THREE.MathUtils.damp(uniforms.ringing.value, glow === 'ringing' ? 1 : 0, 5, delta);
    if (mesh.current) mesh.current.visible = uniforms.strength.value > 0.01;
  });
  return (
    <mesh ref={mesh} rotation-x={-Math.PI / 2} position-y={0.025} renderOrder={2}>
      <planeGeometry args={[3, 3]} />
      <shaderMaterial
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        uniforms={uniforms}
        vertexShader="varying vec2 p; void main() { p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }"
        fragmentShader={`
          uniform vec3 color; uniform float strength, time, ringing; varying vec2 p;
          void main() {
            float r = length(p);
            float ring = smoothstep(0.035, 0.0, abs(r - 0.52)) * 0.9;
            float wave = fract(time * 0.9);
            float waves = smoothstep(0.07, 0.0, abs(r - 0.52 - wave * 0.9)) * (1.0 - wave) * ringing;
            float pool = smoothstep(1.1, 0.0, r) * 0.22;
            gl_FragColor = vec4(color * (ring + waves + pool) * strength, 1.0);
            #include <colorspace_fragment>
          }`}
      />
    </mesh>
  );
}

/** A phone and a paper bag, sized in centimetres to match the hand bone. */
function makeProps(): { phone: THREE.Object3D; bag: THREE.Object3D } {
  const phone = new THREE.Mesh(new THREE.BoxGeometry(14.5, 0.9, 7.2), new THREE.MeshStandardMaterial({ color: '#0c0d10', roughness: 0.2, metalness: 0.4 }));
  phone.position.set(9, 3.2, 0);
  phone.rotation.set(0, 0.25, 0);
  const bag = new THREE.Group();
  const paper = new THREE.MeshStandardMaterial({ color: '#b98d5a', roughness: 0.95 });
  const sack = new THREE.Mesh(new THREE.BoxGeometry(24, 11, 17), paper);
  sack.position.set(21, 1, 0);
  const label = new THREE.Mesh(new THREE.BoxGeometry(9, 11.3, 9), new THREE.MeshStandardMaterial({ color: '#f1efe6', roughness: 0.8 }));
  label.position.copy(sack.position);
  bag.add(sack, label);
  for (const object of [phone, sack]) object.castShadow = true;
  phone.visible = false;
  bag.visible = false;
  return { phone, bag };
}

useGLTF.preload('/world/moves.glb');
for (const model of Object.keys(MODELS)) useGLTF.preload(`/world/${model}.glb`);
