import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { SyntheticEvent } from 'react';
import { messageOf } from '../lib/api';
import { go, href } from '../lib/route';
import { Sheet } from '../ui/bits';
import { Alert, Choice, Field } from '../ui/fields';
import { spaces } from './data';
import type { SpaceSummary } from './data';
import { useAction } from './parts';
import { homes, pond, ringRadius, TREE } from './village/layout';
import './spaces.css';

const open = (id: string) => {
  go({ page: 'space', id, tab: 'world' });
};

export function SpacesHome({ guest }: { guest: boolean }) {
  const [list, setList] = useState<SpaceSummary[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const demo = useAction();

  useEffect(() => {
    const load = () => {
      spaces
        .list()
        .then((l) => {
          setList(l);
          setFailed(null);
        })
        .catch((err: unknown) => {
          setFailed(messageOf(err));
        });
    };
    load();
    // Something may have happened while another page was open.
    window.addEventListener('focus', load);
    return () => {
      window.removeEventListener('focus', load);
    };
  }, []);

  const mine = list?.filter((s) => !s.demo) ?? [];
  const oldDemo = list?.find((s) => s.demo);

  return (
    <div className="spaces-home">
      <header className="space-head">
        <div>
          <h1>Your spaces</h1>
          <p>A space is you and the people you count on. Each one has its own world.</p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            setCreating(true);
          }}
        >
          <Plus size={15} /> Create a space
        </button>
      </header>
      {failed && <Alert>{failed}</Alert>}

      <div className="space-cards">
        {mine.map((s) => (
          <a key={s.id} className="space-card" href={href({ page: 'space', id: s.id, tab: 'world' })}>
            <Village people={s.people.length} />
            <strong>{s.name}</strong>
            <span>
              {s.people.length} {s.people.length === 1 ? 'person' : 'people'} · {s.live ? 'Live' : 'Practice'}
            </span>
            <b className={s.needsYou > 0 ? 'hot' : ''}>{s.needsYou > 0 ? `${String(s.needsYou)} need you` : s.open > 0 ? `${String(s.open)} open` : 'All quiet'}</b>
          </a>
        ))}
        {list && mine.length === 0 && (
          <button
            type="button"
            className="space-card empty-card"
            onClick={() => {
              setCreating(true);
            }}
          >
            <Village people={0} />
            <strong>Create your first space</strong>
            <span>Name it, and its world is built. Then add family, friends or a neighbour.</span>
          </button>
        )}
        <section className="space-card demo-card">
          <Village people={6} />
          <strong>Demo family</strong>
          <span>Five made-up people with tasks under way. They answer by themselves, and nothing is sent.</span>
          {demo.error && <Alert>{demo.error}</Alert>}
          <div className="row">
            {oldDemo && (
              <button
                type="button"
                className="btn btn-ghost btn-small"
                onClick={() => {
                  open(oldDemo.id);
                }}
              >
                Continue
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-small"
              disabled={demo.busy}
              onClick={() => {
                demo.run(async () => {
                  open((await spaces.demo()).id);
                });
              }}
            >
              {demo.busy ? 'Opening…' : oldDemo ? 'Start over' : 'Open the demo'}
            </button>
          </div>
        </section>
      </div>
      {!guest && (
        <p className="space-note">
          Looking for the circles you made before? <a href={href({ page: 'circles' })}>They are still here.</a>
        </p>
      )}
      <Sheet
        open={creating}
        title="Create a space"
        onClose={() => {
          setCreating(false);
        }}
      >
        <NewSpace guest={guest} />
      </Sheet>
    </div>
  );
}

const WALLS = ['#fbf3e4', '#f3e2c4', '#e9efe6', '#f6e1d8', '#e3ebf2', '#f1e9d2'];
const ROOFS = ['#a4553b', '#6c7a86', '#8a4a37', '#6f7d5d', '#9b6a4b', '#5f6670'];

/** The space's village in miniature: a cottage for each person around Huddle's oak, at golden hour. */
function Village({ people }: { people: number }) {
  const count = Math.max(people, 1);
  const radius = ringRadius(count);
  const places = homes(count);
  const pondAt = pond(count);
  // Seen from the pond side and a little above: depth squashed, further away is smaller.
  const at = (x: number, z: number) => ({ x: x * 3.2, y: z * 1.25, s: 0.82 + (z / radius) * 0.2 });
  const back = [...places].sort((a, b) => a.house[1] - b.house[1]);
  const tree = at(TREE[0], TREE[1]);
  const water = at(...pondAt.at);
  return (
    <svg className="plan village" viewBox="-110 -46 220 92" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#a9c3e0" />
          <stop offset="0.55" stopColor="#f6d2a2" />
          <stop offset="1" stopColor="#f0c08a" />
        </linearGradient>
        <radialGradient id="green" cx="0.5" cy="0.45" r="0.6">
          <stop offset="0" stopColor="#a9c46a" />
          <stop offset="1" stopColor="#7e9a4c" />
        </radialGradient>
        <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#ffd38a" stopOpacity="0.9" />
          <stop offset="1" stopColor="#ffd38a" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect x="-110" y="-46" width="220" height="92" fill="url(#sky)" />
      <path d="M-110 -14 Q -70 -30 -30 -18 T 40 -20 T 110 -16 V 46 H -110 Z" fill="#9bb070" opacity="0.6" />
      <ellipse cx="0" cy="4" rx={radius * 4.1} ry={radius * 1.75} fill="url(#green)" />
      <ellipse cx="0" cy="4" rx={(radius - 2.4) * 3.2} ry={(radius - 2.4) * 1.25} fill="none" stroke="#efe0c4" strokeWidth="2.2" opacity="0.85" />
      <ellipse cx={water.x} cy={water.y} rx={pondAt.radius * 3.2} ry={pondAt.radius * 0.9} fill="#6f9fab" />
      {back.map((home) => {
        const i = places.indexOf(home);
        const p = at(...home.house);
        const free = i >= people;
        const w = 13 * p.s;
        const h = 9 * p.s;
        return (
          <g key={i} transform={`translate(${p.x.toFixed(1)} ${(p.y - 4).toFixed(1)})`} opacity={free ? 0.35 : 1}>
            <rect x={-w / 2} y={-h / 2} width={w} height={h} rx="0.8" fill={WALLS[i % WALLS.length]} />
            <path d={`M ${(-w / 2 - 1.6).toFixed(1)} ${(-h / 2).toFixed(1)} L 0 ${(-h / 2 - 7 * p.s).toFixed(1)} L ${(w / 2 + 1.6).toFixed(1)} ${(-h / 2).toFixed(1)} Z`} fill={ROOFS[i % ROOFS.length]} />
            <rect x={-1.4 * p.s} y={h / 2 - 5 * p.s} width={2.8 * p.s} height={5 * p.s} rx="0.4" fill="#4a5d57" />
            <rect x={w / 2 - 4.4 * p.s} y={-1.8 * p.s} width={2.6 * p.s} height={2.6 * p.s} fill="#ffcf85" />
          </g>
        );
      })}
      <ellipse cx={tree.x} cy={tree.y - 8} rx="16" ry="12" fill="url(#glow)" />
      <rect x={tree.x - 0.9} y={tree.y - 6} width="1.8" height="8" fill="#6b4a2f" />
      <circle cx={tree.x - 4} cy={tree.y - 9} r="6" fill="#6f8f3f" />
      <circle cx={tree.x + 4} cy={tree.y - 10} r="6.5" fill="#7a9a46" />
      <circle cx={tree.x} cy={tree.y - 14} r="6.5" fill="#86a64f" />
      <circle cx={tree.x} cy={tree.y + 3} r="1.6" fill="#2a2219" />
    </svg>
  );
}

function NewSpace({ guest }: { guest: boolean }) {
  const { busy, error, run } = useAction();
  const [name, setName] = useState('');
  const [mode, setMode] = useState<'practice' | 'live'>('practice');
  const [phone, setPhone] = useState('');
  const submit = (e: SyntheticEvent) => {
    e.preventDefault();
    run(async () => {
      open((await spaces.create({ name, live: mode === 'live', phone })).id);
    });
  };
  return (
    <form className="sheet-body" onSubmit={submit}>
      <Field label="Name" value={name} placeholder="Home" autoFocus onChange={setName} />
      {!guest && (
        <Choice
          label="How do you want to start?"
          value={mode}
          options={[
            ['practice', 'Practice'],
            ['live', 'Live'],
          ]}
          onChange={setMode}
          hint={
            mode === 'practice'
              ? 'Nothing is sent. You can answer for everyone, and go live later.'
              : 'Real texts and calls through Twilio, starting with the invitations.'
          }
        />
      )}
      {mode === 'live' && (
        <Field
          label="Your phone number (optional)"
          type="tel"
          value={phone}
          placeholder="+1 415 555 0123"
          hint="Huddle texts you when something is done, or when nobody can help."
          onChange={setPhone}
        />
      )}
      {error && <Alert>{error}</Alert>}
      <div className="row">
        <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>
          {busy ? 'Building…' : 'Create the space'}
        </button>
      </div>
    </form>
  );
}
