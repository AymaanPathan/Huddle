import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import type { RefObject } from 'react';
import type { Group } from 'three';

// A small person: legs, arms, a face, hair and clothes. Each one looks like
// themselves (from their name and who they are), and does what they are doing.

export interface Look {
  skin: string;
  hair: string;
  style: 'short' | 'long' | 'bun' | 'elder';
  shirt: string;
  pants: string;
  /** A long kurta or dress instead of trousers. */
  long: boolean;
  elder: boolean;
}

export type Doing = 'idle' | 'asleep' | 'ringing' | 'said-yes' | 'waiting' | 'texted' | 'walking';

const SKINS = ['#f3cfb1', '#e6b48f', '#d39a72', '#b97c55', '#94603f'];
const HAIRS = ['#1e1611', '#2d1e15', '#3d281a', '#4d3322', '#5a3a22'];
const PANTS = ['#2f3a4f', '#3b3b44', '#4a3f35', '#26354a'];
const WOMEN = /daughter|mother|mom|maa|mummy|wife|sister|aunt|nani|dadi|grand(ma|mother)|bhabhi|didi|niece|girl|lady|woman/i;

function hash(text: string): number {
  return Array.from({ length: text.length }, (_, i) => text.charCodeAt(i)).reduce((a, b) => (a * 31 + b) % 100_003, 7);
}

export function lookFor(name: string, relation: string, hue: number, elder = false): Look {
  const h = hash(name);
  const woman = WOMEN.test(relation);
  const shirt = `hsl(${String(hue)}, 62%, ${elder ? 92 : 56}%)`;
  return {
    skin: SKINS[h % SKINS.length] ?? '#d39a72',
    hair: elder ? '#ecebe6' : (HAIRS[h % HAIRS.length] ?? '#2d1e15'),
    style: elder ? 'elder' : woman ? (h % 2 === 0 ? 'long' : 'bun') : 'short',
    shirt,
    pants: PANTS[h % PANTS.length] ?? '#2f3a4f',
    long: woman || elder,
    elder,
  };
}

interface CharacterProps {
  look: Look;
  doing: Doing;
  /** Walks around the front yard while idle. */
  wander?: boolean;
  scale?: number;
  seed?: number;
}

export function Character({ look, doing, wander, scale = 1, seed = 0 }: CharacterProps) {
  const root = useRef<Group>(null);
  const body = useRef<Group>(null);
  const head = useRef<Group>(null);
  const eyes = useRef<Group>(null);
  const armL = useRef<Group>(null);
  const armR = useRef<Group>(null);
  const legL = useRef<Group>(null);
  const legR = useRef<Group>(null);
  const last = useRef<[number, number]>([0, 0]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime + seed;
    const [r, b, hd, ey, al, ar, ll, lr] = [root.current, body.current, head.current, eyes.current, armL.current, armR.current, legL.current, legR.current];
    if (!r || !b || !hd || !ey || !al || !ar || !ll || !lr) return;

    // Strolling around the yard.
    let speed = doing === 'walking' ? 1 : 0;
    if (wander && doing === 'idle') {
      const x = Math.sin(t * 0.32) * 0.55;
      const z = Math.sin(t * 0.21) * 0.3;
      const [px, pz] = last.current;
      const dx = x - px;
      const dz = z - pz;
      speed = Math.min(1, Math.hypot(dx, dz) * 90);
      if (Math.hypot(dx, dz) > 0.0004) r.rotation.y = Math.atan2(dx, dz);
      r.position.set(x, 0, z);
      last.current = [x, z];
    } else if (doing !== 'walking') {
      r.position.set(0, 0, 0);
      r.rotation.y = 0;
    }

    // Legs and arms swing while walking.
    const step = Math.sin(t * 9) * 0.55 * speed;
    ll.rotation.x = step;
    lr.rotation.x = -step;
    al.rotation.set(-step * 0.8, 0, 0.12);
    ar.rotation.set(step * 0.8, 0, -0.12);
    b.position.y = Math.abs(Math.sin(t * 9)) * 0.04 * speed;
    b.rotation.set(look.elder ? 0.12 : 0, 0, 0);
    hd.rotation.set(0, Math.sin(t * 0.6) * 0.35 * (1 - speed), 0);

    // Blink every few seconds.
    ey.scale.y = (t + seed) % 4.2 < 0.12 ? 0.1 : 1;

    switch (doing) {
      case 'ringing':
        // Phone to the ear, bouncing.
        ar.rotation.set(-2.5, 0, -0.35);
        b.position.y = Math.abs(Math.sin(t * 7)) * 0.08;
        hd.rotation.set(0, 0, 0.22);
        break;
      case 'said-yes':
        // Waving.
        ar.rotation.set(0, 0, -2.6 + Math.sin(t * 9) * 0.35);
        hd.rotation.set(-0.1, 0, Math.sin(t * 3) * 0.1);
        break;
      case 'asleep':
        b.rotation.set(0.18, 0, 0.1);
        hd.rotation.set(0.45, 0, 0.15);
        ey.scale.y = 0.1;
        b.scale.y = 1 + Math.sin(t * 1.2) * 0.015;
        break;
      case 'texted':
        // Reading a message.
        ar.rotation.set(-1.2, 0, -0.2);
        al.rotation.set(-1.2, 0, 0.2);
        hd.rotation.set(0.35, 0, 0);
        break;
      default:
        b.scale.y = 1 + Math.sin(t * 2) * 0.012;
    }
  });

  const phone = doing === 'ringing' || doing === 'texted';
  return (
    <group ref={root} scale={scale}>
      <group ref={body}>
        {/* Legs */}
        <Leg ref={legL} x={-0.09} look={look} />
        <Leg ref={legR} x={0.09} look={look} />

        {/* Body */}
        <mesh position={[0, 0.8, 0]} castShadow>
          <capsuleGeometry args={[0.18, 0.28, 4, 14]} />
          <meshStandardMaterial color={look.shirt} roughness={0.75} />
        </mesh>
        {look.long && (
          <mesh position={[0, 0.5, 0]} castShadow>
            <cylinderGeometry args={[0.2, 0.27, 0.36, 14, 1, true]} />
            <meshStandardMaterial color={look.shirt} roughness={0.75} side={2} />
          </mesh>
        )}

        {/* Arms */}
        <Arm ref={armL} x={-0.24} look={look} />
        <Arm ref={armR} x={0.24} look={look} phone={phone} stick={look.elder && doing !== 'ringing'} />

        {/* Head */}
        <group ref={head} position={[0, 1.24, 0]}>
          <mesh castShadow>
            <sphereGeometry args={[0.19, 20, 16]} />
            <meshStandardMaterial color={look.skin} roughness={0.55} />
          </mesh>
          <group ref={eyes} position={[0, 0.02, 0.172]}>
            {[-0.065, 0.065].map((x) => (
              <mesh key={x} position={[x, 0, 0]}>
                <sphereGeometry args={[0.026, 10, 8]} />
                <meshStandardMaterial color="#1a1412" roughness={0.3} />
              </mesh>
            ))}
          </group>
          {/* Cheeks */}
          {[-0.11, 0.11].map((x) => (
            <mesh key={x} position={[x, -0.05, 0.15]}>
              <sphereGeometry args={[0.03, 8, 6]} />
              <meshStandardMaterial color="#e98a7a" transparent opacity={0.55} />
            </mesh>
          ))}
          <Hair look={look} />
          {look.elder && <Glasses />}
        </group>
      </group>

      {doing === 'asleep' && (
        <Html position={[0.25, 1.7, 0]} center distanceFactor={14} style={{ pointerEvents: 'none' }}>
          <div className="zzz">
            <span>z</span>
            <span>z</span>
            <span>z</span>
          </div>
        </Html>
      )}
    </group>
  );
}

type Limb = RefObject<Group | null>;

function Leg({ ref, x, look }: { ref: Limb; x: number; look: Look }) {
  return (
    <group ref={ref} position={[x, 0.5, 0]}>
      <mesh position={[0, -0.23, 0]} castShadow>
        <capsuleGeometry args={[0.068, 0.3, 4, 10]} />
        <meshStandardMaterial color={look.pants} roughness={0.8} />
      </mesh>
      <mesh position={[0, -0.47, 0.04]} castShadow>
        <boxGeometry args={[0.13, 0.07, 0.2]} />
        <meshStandardMaterial color="#3a2a22" roughness={0.7} />
      </mesh>
    </group>
  );
}

function Arm({ ref, x, look, phone, stick }: { ref: Limb; x: number; look: Look; phone?: boolean; stick?: boolean }) {
  return (
    <group ref={ref} position={[x, 0.98, 0]}>
      <mesh position={[0, -0.18, 0]} castShadow>
        <capsuleGeometry args={[0.055, 0.26, 4, 10]} />
        <meshStandardMaterial color={look.shirt} roughness={0.75} />
      </mesh>
      <mesh position={[0, -0.37, 0]}>
        <sphereGeometry args={[0.055, 12, 10]} />
        <meshStandardMaterial color={look.skin} roughness={0.6} />
      </mesh>
      {phone && (
        <mesh position={[0, -0.42, 0.05]} rotation={[0.3, 0, 0]}>
          <boxGeometry args={[0.07, 0.13, 0.02]} />
          <meshStandardMaterial color="#1b1b22" emissive="#7cc4ff" emissiveIntensity={0.6} />
        </mesh>
      )}
      {stick && (
        <mesh position={[0.02, -0.68, 0.05]}>
          <cylinderGeometry args={[0.018, 0.018, 0.66, 6]} />
          <meshStandardMaterial color="#7a5233" />
        </mesh>
      )}
    </group>
  );
}

function Hair({ look }: { look: Look }) {
  const material = <meshStandardMaterial color={look.hair} roughness={0.9} />;
  if (look.style === 'elder') {
    // White hair round the back and sides, and a moustache.
    return (
      <group>
        <mesh position={[0, 0.03, -0.03]} rotation={[0.2, 0, 0]}>
          <torusGeometry args={[0.17, 0.05, 8, 20, Math.PI * 1.2]} />
          {material}
        </mesh>
        <mesh position={[0, -0.075, 0.175]}>
          <boxGeometry args={[0.13, 0.03, 0.03]} />
          {material}
        </mesh>
      </group>
    );
  }
  return (
    <group>
      {/* Top of the head */}
      <mesh position={[0, 0.035, -0.015]} rotation={[-0.25, 0, 0]}>
        <sphereGeometry args={[0.205, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2]} />
        {material}
      </mesh>
      {look.style === 'long' && (
        <mesh position={[0, -0.12, -0.09]}>
          <capsuleGeometry args={[0.15, 0.22, 4, 12]} />
          {material}
        </mesh>
      )}
      {look.style === 'bun' && (
        <mesh position={[0, 0.12, -0.16]}>
          <sphereGeometry args={[0.09, 12, 10]} />
          {material}
        </mesh>
      )}
    </group>
  );
}

function Glasses() {
  return (
    <group position={[0, 0.02, 0.185]}>
      {[-0.065, 0.065].map((x) => (
        <mesh key={x} position={[x, 0, 0]}>
          <torusGeometry args={[0.045, 0.008, 6, 16]} />
          <meshStandardMaterial color="#2a2a2a" />
        </mesh>
      ))}
      <mesh>
        <boxGeometry args={[0.04, 0.008, 0.008]} />
        <meshStandardMaterial color="#2a2a2a" />
      </mesh>
    </group>
  );
}
