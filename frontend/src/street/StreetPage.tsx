import { Html, PerformanceMonitor, useProgress } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { ArrowUp, Check, Clock, Eye, FastForward, Pause, PhoneCall, PhoneMissed, PhoneOff, Play, RotateCcw } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { Suspense, use, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { SyntheticEvent } from 'react';
import * as THREE from 'three';
import { Actor } from './Actor.tsx';
import { Camera } from './Camera.tsx';
import { Scenery } from './Scenery.tsx';
import { clockText, PEOPLE, PERSON_IDS, SCENARIOS, Story } from './story.ts';
import type { Call, PersonId, Task, View } from './story.ts';
import { groundAt } from './town.ts';
import '@fontsource-variable/bricolage-grotesque/wght.css';
import '@fontsource-variable/figtree/wght.css';
import './street.css';

// The signs are painted onto the buildings, so their letters must be ready first.
const fonts = Promise.all(['700 66px "Bricolage Grotesque Variable"', '700 70px "Figtree Variable"'].map((f) => document.fonts.load(f, 'Huddle'))).catch(() => []);

export function StreetPage() {
  const story = useMemo(() => new Story(), []);
  const view = useSyncExternalStore(story.subscribe, story.getView);
  const [free, setFree] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const [dpr, setDpr] = useState(() => Math.min(window.devicePixelRatio, 1.5));
  const [speed, setSpeed] = useState(1);
  const [paused, setPaused] = useState(false);
  const composer = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    story.speed = speed;
    story.paused = paused;
  }, [story, speed, paused]);

  const ask = (text: string): boolean => {
    setFree(false);
    setPaused(false);
    return story.ask(text);
  };
  const running = view.stage !== 'ask' && view.stage !== 'done' && view.stage !== 'stopped';

  return (
    <main className="street">
      <Canvas
        className="street-canvas"
        shadows={{ type: THREE.PCFShadowMap }}
        dpr={dpr}
        camera={{ fov: 36, near: 0.1, far: 420, position: [3.2, 3.1, 16.6] }}
        gl={{ antialias: true, powerPreference: 'high-performance', toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 0.95 }}
      >
        <PerformanceMonitor
          flipflops={3}
          onDecline={() => {
            setDpr((d) => Math.max(0.75, d - 0.25));
          }}
        />
        <Suspense fallback={null}>
          <World onDrawn={() => { setDrawn(true); }} story={story} view={view} free={free} onFree={() => { setFree(true); }} onHuddle={() => composer.current?.focus()} />
        </Suspense>
      </Canvas>
      <div className="street-shade" aria-hidden="true" />
      <Loader drawn={drawn} />

      <header className="street-top">
        <a className="street-brand" href="#/">
          huddle
        </a>
        <span className="street-tag">Simulation, no real calls</span>
        <span className="street-time">
          <Clock size={14} /> {clockText(view.clock)}
        </span>
      </header>

      <AnimatePresence mode="wait">
        {view.stage === 'ask' ? (
          <Ask key="ask" onAsk={ask} note={view.note} input={composer} />
        ) : (
          <Panel key="panel" view={view} story={story} onAgain={() => { setFree(false); story.reset(); }} />
        )}
      </AnimatePresence>

      <div className="street-controls">
        {free && (
          <button
            type="button"
            className="street-follow"
            onClick={() => {
              setFree(false);
            }}
          >
            <Eye size={15} /> {running ? 'Follow the story' : 'Back to the street'}
          </button>
        )}
        {running && (
          <>
            <button type="button" aria-label={paused ? 'Play' : 'Pause'} title={paused ? 'Play' : 'Pause'} onClick={() => { setPaused(!paused); }}>
              {paused ? <Play size={16} /> : <Pause size={16} />}
            </button>
            <button type="button" aria-pressed={speed > 1} aria-label="Double speed" title="Double speed" onClick={() => { setSpeed(speed > 1 ? 1 : 2); }}>
              <FastForward size={16} />
            </button>
          </>
        )}
      </div>
    </main>
  );
}

// ── The street itself ────────────────────────────────────────

function World({ onDrawn, story, view, free, onFree, onHuddle }: { onDrawn: () => void; story: Story; view: View; free: boolean; onFree: () => void; onHuddle: () => void }) {
  use(fonts);
  const frames = useRef(0);
  useFrame((_, delta) => {
    story.tick(Math.min(delta, 0.1));
    // The first pictures take longest, while the graphics card gets ready.
    if (++frames.current === 5) onDrawn();
  }, -1);
  return (
    <>
      <Scenery />
      {PERSON_IDS.map((id) => (
        <Actor key={id} id={id} story={story}>
          <Label id={id} view={view} onHuddle={onHuddle} />
        </Actor>
      ))}
      {view.link && <Link points={view.link.points} />}
      <Camera story={story} shot={view.shot} free={free} onFree={onFree} />
    </>
  );
}

const RINGING = { ringing: 'Ringing', call: 'On the phone', yes: null, no: null } as const;

/** Name, what they are doing, and what they are saying. */
function Label({ id, view, onHuddle }: { id: PersonId; view: View; onHuddle: () => void }) {
  const { name, role } = PEOPLE[id];
  const glow = view.glow[id] ?? null;
  const badge = view.badge[id];
  const call = view.calls.findLast((c) => c.who === id);
  const { shot } = view;
  // Huddle's side of the call appears next to the person on the line.
  const onLine = glow === 'call' && view.saying?.who === 'huddle' && shot.kind === 'person' && shot.who === id;
  const saying = view.saying && (view.saying.who === id || onLine) ? view.saying.text : null;
  const inShot = shot.kind === 'street' || (shot.kind === 'pair' ? shot.a === id || shot.b === id : shot.who === id);
  const status = (glow && RINGING[glow]) ?? (glow === 'no' ? call?.result : null) ?? badge ?? role;
  if (!inShot || (id === 'pharmacist' && shot.kind === 'street')) return null;
  return (
    <Html center zIndexRange={[20, 10]} className="street-label-wrap" style={{ pointerEvents: 'none' }}>
      <div className={`street-label ${glow ? `is-${glow}` : ''}`}>
        <AnimatePresence>
          {saying && (
            <motion.p key={saying} className={onLine ? 'street-says from-huddle' : 'street-says'} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.22 }}>
              {onLine && <b>Huddle</b>}
              {saying}
            </motion.p>
          )}
        </AnimatePresence>
        {id === 'huddle' && view.stage === 'ask' ? (
          <button type="button" className="street-name" onClick={onHuddle}>
            <strong>Talk to Huddle</strong>
          </button>
        ) : (
          <span className="street-name">
            <strong>{name}</strong>
            <span>{status}</span>
          </span>
        )}
      </div>
    </Html>
  );
}

/** Light running along the pavement between two people who work together. */
function Link({ points }: { points: (readonly [number, number])[] }) {
  const uniforms = useMemo(() => ({ time: { value: 0 } }), []);
  const geometry = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3(
      points.map(([x, z], i) => new THREE.Vector3(x, 0, i === 1 ? z : z + 0.9)),
      false,
      'centripetal',
    );
    const steps = 120;
    const length = curve.getLength();
    const position: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= steps; i++) {
      const p = curve.getPointAt(i / steps);
      const t = curve.getTangentAt(i / steps);
      const y = groundAt(p.x, p.z) + 0.03;
      for (const side of [-1, 1]) {
        position.push(p.x - t.z * 0.07 * side, y, p.z + t.x * 0.07 * side);
        uv.push((i / steps) * length, side);
      }
      if (i < steps) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    return g;
  }, [points]);
  useFrame((_, delta) => {
    uniforms.time.value += delta;
  });
  return (
    <mesh geometry={geometry} renderOrder={3}>
      <shaderMaterial
        transparent
        depthWrite={false}
        side={THREE.DoubleSide}
        blending={THREE.AdditiveBlending}
        uniforms={uniforms}
        vertexShader="varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }"
        fragmentShader={`
          uniform float time; varying vec2 vUv;
          void main() {
            float edge = smoothstep(1.0, 0.2, abs(vUv.y));
            float dash = smoothstep(0.1, 0.4, fract(vUv.x * 0.55 - time * 0.8)) * 0.8 + 0.2;
            float drawn = smoothstep(0.0, 1.0, time * 22.0 - vUv.x);
            gl_FragColor = vec4(vec3(0.3, 0.95, 0.5) * edge * dash * drawn, 1.0);
            #include <colorspace_fragment>
          }`}
      />
    </mesh>
  );
}

// ── The page on top ──────────────────────────────────────────

function Loader({ drawn }: { drawn: boolean }) {
  const { progress } = useProgress();
  return (
    <AnimatePresence>
      {!drawn && (
        <motion.div className="street-loading" exit={{ opacity: 0 }} transition={{ duration: 0.9 }} role="status">
          <p>Walking over to Dad’s street</p>
          <span className="street-bar">
            <span style={{ transform: `scaleX(${String(progress / 100)})` }} />
          </span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Ask({ onAsk, note, input }: { onAsk: (text: string) => boolean; note: string | null; input: React.RefObject<HTMLTextAreaElement | null> }) {
  const [text, setText] = useState('');
  const submit = (e?: SyntheticEvent): void => {
    e?.preventDefault();
    if (text.trim()) onAsk(text.trim());
  };
  return (
    <motion.form className="street-ask" onSubmit={submit} initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 24 }}>
      <label htmlFor="street-request">What needs to happen?</label>
      <div className="street-field">
        <textarea
          id="street-request"
          ref={input}
          rows={2}
          value={text}
          placeholder="Tell Huddle in your own words"
          onChange={(e) => {
            setText(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) submit(e);
          }}
        />
        <button type="submit" aria-label="Ask Huddle" disabled={!text.trim()}>
          <ArrowUp size={18} />
        </button>
      </div>
      {note && (
        <p className="street-note" role="status">
          {note}
        </p>
      )}
      <div className="street-examples">
        {SCENARIOS.map((s) => (
          <button key={s.id} type="button" onClick={() => onAsk(s.example)}>
            {s.example}
          </button>
        ))}
      </div>
    </motion.form>
  );
}

const HEADINGS: Record<View['stage'], string> = {
  ask: '',
  understanding: 'Understanding',
  calling: 'Calling people, one at a time',
  approve: 'Here’s the plan',
  doing: 'Getting it done',
  done: 'Done',
  stopped: 'Stopped. Nobody was asked to do anything.',
};

function Panel({ view, story, onAgain }: { view: View; story: Story; onAgain: () => void }) {
  const { stage } = view;
  const over = stage === 'done' || stage === 'stopped';
  const asked = view.calls.filter((c, i) => view.calls.findIndex((x) => x.who === c.who) === i && c.who !== 'dad');
  return (
    <motion.aside className="street-panel" aria-live="polite" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 24 }}>
      <p className="street-request">{view.request}</p>
      <h1>{HEADINGS[stage]}</h1>

      {stage === 'done' && view.note && <p className="street-summary">{view.note}</p>}

      {(stage === 'understanding' || stage === 'calling') && view.needs.length > 0 && (
        <ul className="street-needs">
          {view.needs.map((need) => (
            <motion.li key={need} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }}>
              {need}
            </motion.li>
          ))}
          {view.deadline && <li className="street-deadline">{view.deadline}</li>}
        </ul>
      )}

      {stage !== 'doing' && stage !== 'done' && asked.length > 0 && (
        <ul className="street-calls">
          <AnimatePresence initial={false}>
            {asked.map((call) => (
              <CallRow key={call.who} call={call} />
            ))}
          </AnimatePresence>
        </ul>
      )}

      {view.tasks.length > 0 && stage !== 'stopped' && (
        <ol className="street-tasks">
          {view.tasks.map((task) => (
            <TaskRow key={task.who} task={task} />
          ))}
        </ol>
      )}

      {stage === 'approve' && view.tasks.length > 1 && (
        <motion.div className="street-approve" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.5 }}>
          <button type="button" className="street-yes" onClick={() => { story.decide(true); }}>
            Approve
          </button>
          <button type="button" onClick={() => { story.decide(false); }}>
            Not now
          </button>
        </motion.div>
      )}
      {over && (
        <button type="button" className="street-again" onClick={onAgain}>
          <RotateCcw size={15} /> Ask something else
        </button>
      )}
    </motion.aside>
  );
}

function CallRow({ call }: { call: Call }) {
  const Icon = call.state === 'missed' ? PhoneMissed : call.state === 'done' ? PhoneOff : PhoneCall;
  const last = call.lines.at(-1);
  return (
    <motion.li className={`is-${call.state}`} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }}>
      <Icon size={15} aria-hidden="true" />
      <div>
        <strong>{PEOPLE[call.who].name}</strong>
        <span>{call.result ?? (call.state === 'ringing' ? 'Ringing…' : 'Talking')}</span>
        {call.state === 'talking' && last && last.who !== 'you' && (
          <p>
            <b>{PEOPLE[last.who].name}:</b> {last.text}
          </p>
        )}
      </div>
    </motion.li>
  );
}

const TASK_TEXT: Record<Task['state'], string> = { planned: 'Not asked yet', confirmed: 'Confirmed', doing: 'On it now', done: 'Done' };

function TaskRow({ task }: { task: Task }) {
  return (
    <motion.li className={`is-${task.state}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      <span className="street-tick">{task.state === 'done' && <Check size={13} strokeWidth={3} />}</span>
      <div>
        <strong>{PEOPLE[task.who].name}</strong>
        <span>{task.what}</span>
      </div>
      <em>{TASK_TEXT[task.state]}</em>
    </motion.li>
  );
}
