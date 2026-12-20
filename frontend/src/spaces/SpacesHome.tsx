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
import { plotsFor } from './plots';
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
            <Skyline people={s.people.length} />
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
            <Skyline people={0} />
            <strong>Create your first space</strong>
            <span>Name it, and its world is built. Then add family, friends or a neighbour.</span>
          </button>
        )}
        <section className="space-card demo-card">
          <Skyline people={6} />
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

/** A small plan of the space's world: one plot per person, around Huddle. */
function Skyline({ people }: { people: number }) {
  const plots = plotsFor(Math.min(24, Math.max(8, people)));
  const tall = 2 * Math.max(...plots.map((p) => Math.abs(p.z))) + 7;
  return (
    <svg className="plan" viewBox={`${String(-tall)} ${String(-tall / 2)} ${String(tall * 2)} ${String(tall)}`} aria-hidden="true">
      <rect x="-1.5" y="-1.5" width="3" height="3" rx="0.6" className="plan-middle" />
      {plots.map((p, i) => (
        <rect key={i} x={p.x - 1.5} y={p.z - 1.5} width="3" height="3" rx="0.6" className={i < people ? 'plan-taken' : 'plan-free'} />
      ))}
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
