import { OrbitControls } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import { Moon, MousePointer2, Sun, Sunset } from 'lucide-react';
import { useMemo } from 'react';
import { clock, hourOfDay, useNow } from '../lib/time';
import type { CircleDetail, RunView } from '../lib/types';
import type { Focus } from './focus';
import { doorstep, HOSPITAL, layout, PARENT, PHARMACY, TOWER } from './layout';
import type { Spot, Vec } from './layout';
import { lookFor } from './Character';
import { Arc, House, Island, Person, Road, Shop, Tag, Tower, Tree, Walker } from './parts';
import type { PersonState } from './parts';

interface WorldProps {
  circle: CircleDetail;
  /** Open everyday runs: someone is on their way to the pharmacy, or has been texted. */
  runs: RunView[];
  focus: Focus;
  onPick: (who: string) => void;
}

const COLORS = { call: '#ff8a4c', live: '#ff4d57', yes: '#4fe39a', text: '#7cc4ff' };

type Daylight = 'day' | 'dusk' | 'night';

function daylightAt(hour: number): Daylight {
  if (hour < 5.5 || hour >= 19.5) return 'night';
  if (hour < 7 || hour >= 17.5) return 'dusk';
  return 'day';
}

export function World({ circle, runs, focus, onPick }: WorldProps) {
  const now = useNow(60_000);
  const zone = circle.parent.timeZone;
  const hour = hourOfDay(now, zone);
  const light = daylightAt(hour);
  const night = light === 'night';
  const { spots, islandRadius } = useMemo(() => layout(circle), [circle]);
  const spotOf = useMemo(() => new Map(spots.map((s) => [s.person.id, s])), [spots]);
  const trees = useMemo(() => treesFor(islandRadius, spots), [islandRadius, spots]);
  const live = circle.live;
  const parentDoor = doorstep(PARENT, 0, 2.9);

  // What each person is doing right now.
  const stateOf = (spot: Spot): PersonState => {
    const id = spot.person.id;
    if (live) {
      if (live.claimedBy === id) return 'said-yes';
      if (live.ringing.includes(id)) return 'ringing';
      if (live.steps.flat().includes(id)) return 'waiting';
    }
    if (focus?.kind === 'run') {
      if (focus.run.owner === id) return 'said-yes';
      if (focus.run.helpers.includes(id)) return 'waiting';
    }
    if (focus?.kind === 'route' && focus.text.includes(id)) return 'texted';
    return spot.person.quietNow ? 'asleep' : 'idle';
  };

  const claimed = live?.claimedBy ? spotOf.get(live.claimedBy) : undefined;
  const walkingOver = claimed?.near && live && (live.status === 'claimed' || live.status === 'connected') ? claimed : undefined;
  const errands = runs.filter((r) => r.status === 'taken' && r.owner && spotOf.get(r.owner)?.near);
  const texted = runs.filter((r) => r.status === 'waiting');
  const busy = new Set([walkingOver?.person.id, ...errands.map((r) => r.owner)]);

  // Far enough back to see the whole island.
  // Narrow screens need to stand further back to fit the sides in.
  const back = typeof window !== 'undefined' && window.innerWidth < 700 ? 1.45 : 1.08;
  const camera: Vec = [0, islandRadius * 1.3 * back, islandRadius * 1.85 * back];
  const lookOf = useMemo(() => new Map(spots.map((s) => [s.person.id, lookFor(s.person.name, s.person.relation, s.hue)])), [spots]);
  const parentLook = useMemo(() => lookFor(circle.parent.name, 'parent', 28, true), [circle.parent.name]);
  const looks = (s: Spot) => lookOf.get(s.person.id) ?? lookFor(s.person.name, s.person.relation, s.hue);

  return (
    <div className={`world world-${light}`}>
      <Canvas shadows dpr={[1, 2]} camera={{ position: camera, fov: 40 }} gl={{ antialias: true }}>
        <fog attach="fog" args={[FOG[light], islandRadius * 3, islandRadius * 6]} />
        <Lights light={light} />
        <OrbitControls
          makeDefault
          target={[0, 0, 2]}
          enablePan={false}
          enableDamping
          minDistance={8}
          maxDistance={islandRadius * 3.4}
          minPolarAngle={0.45}
          maxPolarAngle={1.2}
          autoRotate={!live && !focus}
          autoRotateSpeed={0.25}
        />

        <Island radius={islandRadius} night={night} />
        {spots.map((s) => (
          <Road key={s.person.id} from={doorstep(PARENT, 0, 0.6)} to={s.pos} />
        ))}
        <Road from={PARENT} to={TOWER} />
        <Road from={PARENT} to={PHARMACY} />
        <Road from={PARENT} to={HOSPITAL} />
        {trees.map((t, i) => (
          <Tree key={i} pos={t.pos} size={t.size} />
        ))}

        <Tower pos={TOWER} busy={Boolean(live)} />
        <Shop pos={PHARMACY} kind="pharmacy" />
        <Shop pos={HOSPITAL} kind="hospital" />

        {/* The person this circle looks after */}
        <House
          pos={PARENT}
          facing={0}
          hue={18}
          night={night}
          lit
          big
          glow={live ? 'red' : null}
          onPick={() => {
            onPick('parent');
          }}
        >
          <group position={[0, 0, 2.9]}>
            <Person look={parentLook} state={live ? 'ringing' : 'idle'} wander={!live} scale={1.75} seed={3} />
          </group>
          <Tag position={[0, 4.9, 0]} tone={live ? 'live' : 'home'}>
            <strong>{circle.parent.address || 'Add who this is for'}</strong>
            <span>{live ? live.summary : circle.parent.city || 'Step 1'}</span>
          </Tag>
        </House>

        {/* Helpers */}
        {spots.map((s) => {
          const state = stateOf(s);
          return (
            <House
              key={s.person.id}
              pos={s.pos}
              facing={s.facing}
              hue={s.hue}
              night={night}
              lit={state !== 'asleep'}
              glow={state === 'said-yes' ? 'green' : state === 'ringing' ? 'accent' : null}
              onPick={() => {
                onPick(s.person.id);
              }}
            >
              {!busy.has(s.person.id) && (
                <group position={[0, 0, 2]}>
                  <Person look={looks(s)} state={state} wander scale={1.5} seed={s.hue} />
                </group>
              )}
              <Tag position={[0, 3.7, 0]} tone={TAG_TONE[state]}>
                <strong>{s.person.name}</strong>
                <span>{STATE_TEXT[state] ?? `${s.person.relation}${s.near ? '' : ` · ${s.person.city}`}`}</span>
              </Tag>
            </House>
          );
        })}

        {/* A live call */}
        {live && <Arc from={PARENT} to={TOWER} color={COLORS.live} pulse moving />}
        {live?.ringing.map((id) => {
          const s = spotOf.get(id);
          return s && <Arc key={id} from={TOWER} to={s.pos} color={COLORS.call} moving pulse />;
        })}
        {claimed && <Arc from={claimed.pos} to={PARENT} color={COLORS.yes} pulse width={3.5} label="On the call" />}
        {walkingOver && <Walker path={[doorstep(walkingOver.pos, walkingOver.facing), parentDoor]} look={looks(walkingOver)} seconds={7} />}

        {/* A workflow the panel points at: who is called, in which order */}
        {focus?.kind === 'route' &&
          focus.steps.map((group, g) =>
            group.map((id) => {
              const s = spotOf.get(id);
              return s && <Arc key={`${String(g)}-${id}`} from={PARENT} to={s.pos} color={COLORS.call} moving label={String(g + 1)} />;
            }),
          )}
        {focus?.kind === 'route' &&
          focus.text.map((id) => {
            const s = spotOf.get(id);
            return s && <Arc key={`t-${id}`} from={PARENT} to={s.pos} color={COLORS.text} moving lift={1.6} label="SMS" labelAt={0.8} />;
          })}

        {/* A past run the panel points at */}
        {focus?.kind === 'run' &&
          focus.run.helpers.map((id, i) => {
            const s = spotOf.get(id);
            const yes = focus.run.owner === id;
            return s && <Arc key={id} from={PARENT} to={s.pos} color={yes ? COLORS.yes : COLORS.call} width={yes ? 3.5 : 2} label={yes ? 'Said yes' : String(i + 1)} />;
          })}

        {/* Everyday help on its way */}
        {errands.map((run) => {
          const s = run.owner ? spotOf.get(run.owner) : undefined;
          if (!s) return null;
          const shop = run.type === 'medicine' ? [doorstep(PHARMACY, Math.atan2(-PHARMACY[0], -PHARMACY[2]), 1.1)] : [];
          return <Walker key={run.id} path={[doorstep(s.pos, s.facing), ...shop, parentDoor, doorstep(s.pos, s.facing)]} look={looks(s)} loop seconds={22} />;
        })}
        {texted.map((run) => {
          const s = run.helpers[0] ? spotOf.get(run.helpers[0]) : undefined;
          return s && <Arc key={run.id} from={PARENT} to={s.pos} color={COLORS.text} moving lift={1.4} label={`SMS · ${run.item ?? run.summary}`} labelAt={0.8} />;
        })}
      </Canvas>

      <div className="world-hud">
        <span className="world-time">
          {light === 'night' ? <Moon size={14} /> : light === 'dusk' ? <Sunset size={14} /> : <Sun size={14} />}
          {circle.parent.city || 'Their city'} · {clock(now, zone)}
        </span>
        <span className="world-hint">
          <MousePointer2 size={13} /> Drag to look around · click a house
        </span>
      </div>
    </div>
  );
}

const FOG: Record<Daylight, string> = { day: '#e4eef5', dusk: '#f5e2d6', night: '#d7d6ec' };

const STATE_TEXT: Partial<Record<PersonState, string>> = {
  asleep: 'Asleep · texts only',
  ringing: 'Phone ringing…',
  'said-yes': 'Said yes',
  waiting: 'Next in line',
  texted: 'Gets an SMS',
};

const TAG_TONE: Partial<Record<PersonState, string>> = {
  asleep: 'asleep',
  ringing: 'ringing',
  'said-yes': 'yes',
};

function Lights({ light }: { light: Daylight }) {
  const sun = light === 'day' ? '#fff4e2' : light === 'dusk' ? '#ffb27a' : '#c3c8ff';
  return (
    <>
      <hemisphereLight args={[light === 'night' ? '#b8bdf0' : '#eaf4ff', '#8a7a62', light === 'night' ? 1.3 : 1.5]} />
      <directionalLight
        position={light === 'dusk' ? [14, 6, 8] : [8, 16, 10]}
        color={sun}
        intensity={light === 'day' ? 2.6 : light === 'dusk' ? 2 : 1.3}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-16}
        shadow-camera-right={16}
        shadow-camera-top={16}
        shadow-camera-bottom={-16}
      />
    </>
  );
}

/** Trees around the edge, away from houses. The same every time for the same circle. */
function treesFor(radius: number, spots: Spot[]): { pos: Vec; size: number }[] {
  let seed = 7 + spots.length * 13;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const taken: Vec[] = [PARENT, TOWER, PHARMACY, HOSPITAL, ...spots.map((s) => s.pos)];
  const trees: { pos: Vec; size: number }[] = [];
  for (let i = 0; i < 140 && trees.length < 20; i++) {
    const angle = random() * Math.PI * 2;
    const r = radius * (0.45 + random() * 0.5);
    const pos: Vec = [Math.sin(angle) * r, 0, Math.cos(angle) * r];
    const clear = taken.every((p) => Math.hypot(p[0] - pos[0], p[2] - pos[2]) > 2.8) && !onARoad(pos, spots);
    if (clear) {
      trees.push({ pos, size: 0.7 + random() * 0.6 });
      taken.push(pos);
    }
  }
  return trees;
}

function onARoad(p: Vec, spots: Spot[]): boolean {
  const ends = [...spots.map((s) => s.pos), TOWER, PHARMACY, HOSPITAL];
  return ends.some((end) => {
    const length = Math.hypot(end[0], end[2]);
    const t = Math.max(0, Math.min(1, (p[0] * end[0] + p[2] * end[2]) / (length * length)));
    return Math.hypot(p[0] - end[0] * t, p[2] - end[2] * t) < 0.9;
  });
}
