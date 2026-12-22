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


/** The space in miniature: everyone standing in a circle around Huddle, as on the live screen. */
function Village({ people }: { people: number }) {
  const count = Math.max(people, 1);
  const shown = Math.max(count, 3);
  const half = Math.min(Math.PI * 0.6, (shown - 1) * 0.3);
  const spots = Array.from({ length: shown }, (_, i) => {
    const a = shown === 1 ? 0 : -half + (2 * half * i) / (shown - 1);
    return { x: Math.sin(a) * 74, y: -Math.cos(a) * 26 + 6, free: i >= people };
  });
  return (
    <svg className="plan village" viewBox="-110 -46 220 92" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <radialGradient id="floor" cx="0.5" cy="0.55" r="0.6">
          <stop offset="0" stopColor="#faf6ef" />
          <stop offset="1" stopColor="#ebe2d4" />
        </radialGradient>
      </defs>
      <rect x="-110" y="-46" width="220" height="92" fill="url(#floor)" />
      <ellipse cx="0" cy="6" rx="80" ry="30" fill="none" stroke="#dccfbd" strokeWidth="0.8" />
      {spots.map((p, i) => (
        <g key={i} opacity={p.free ? 0.3 : 1}>
          {!p.free && i < 2 && <path d={`M 0 22 Q ${(p.x / 2).toFixed(1)} ${(p.y / 2).toFixed(1)} ${p.x.toFixed(1)} ${(p.y + 8).toFixed(1)}`} fill="none" stroke={i === 0 ? '#ff8a3d' : '#22b07d'} strokeWidth="1.4" strokeLinecap="round" strokeDasharray={i === 0 ? '3 3' : undefined} />}
          <ellipse cx={p.x} cy={p.y + 9} rx="7" ry="2.4" fill="#fffdf9" stroke={p.free ? '#d8cdbd' : i === 0 ? '#ff8a3d' : i === 1 ? '#22b07d' : '#cfc6b8'} strokeWidth="1" />
          <circle cx={p.x} cy={p.y - 4} r="3" fill="#6c5b48" />
          <path d={`M ${(p.x - 4).toFixed(1)} ${(p.y + 8).toFixed(1)} Q ${p.x.toFixed(1)} ${(p.y - 4).toFixed(1)} ${(p.x + 4).toFixed(1)} ${(p.y + 8).toFixed(1)} Z`} fill={PALETTE[i % PALETTE.length]} />
        </g>
      ))}
      <ellipse cx="0" cy="31" rx="10" ry="3.2" fill="#fffdf9" stroke="#f08a4b" strokeWidth="1.2" />
      <circle cx="0" cy="17" r="3.6" fill="#5a4636" />
      <path d="M -5 30 Q 0 15 5 30 Z" fill="#f08a4b" />
    </svg>
  );
}

const PALETTE = ['#7d86f0', '#e9a23b', '#4aa3a2', '#c77d9b', '#8fa86a', '#d98e63'];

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
