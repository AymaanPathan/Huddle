import { motion } from 'motion/react';
import { ArrowRight, FlaskConical, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { SyntheticEvent } from 'react';
import { messageOf } from '../lib/api';
import { go, href } from '../lib/route';
import { Avatar } from '../ui/bits';
import { Alert, Choice, Field } from '../ui/fields';
import { spaces } from './data';
import type { SpaceSummary } from './data';
import { useAction } from './parts';
import './spaces.css';

const open = (id: string, tab: 'world' | 'people' = 'world') => {
  go({ page: 'space', id, tab });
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
    <div className="page spaces-home">
      <header className="hero">
        <h1>
          Say what you need. <em>The right person</em> does it.
        </h1>
        <p className="lede">
          A Huddle space is you and the people you count on. Huddle asks them by text or phone, finds someone else when they can’t, and shows you who is
          doing what.
        </p>
      </header>
      {failed && <Alert>{failed}</Alert>}

      {mine.length > 0 && (
        <section className="space-list">
          <h2>Your spaces</h2>
          {mine.map((s) => (
            <a key={s.id} className="space-row" href={href({ page: 'space', id: s.id, tab: 'world' })}>
              <strong>{s.name}</strong>
              <span className="faces">
                {s.people.slice(0, 6).map((p) => (
                  <Avatar key={p.id} name={p.name} size={30} />
                ))}
                {s.people.length > 6 && <small>+{s.people.length - 6}</small>}
              </span>
              <span className="space-row-state">
                {s.needsYou > 0 ? <b>{s.needsYou} need you</b> : s.open > 0 ? `${s.open} open` : 'All quiet'}
                <span className={s.live ? 'mode live' : 'mode'}>{s.live ? 'Live' : 'Practice'}</span>
              </span>
              <ArrowRight size={18} />
            </a>
          ))}
        </section>
      )}

      <div className="two-ways">
        {creating ? (
          <NewSpace
            guest={guest}
            onCancel={() => {
              setCreating(false);
            }}
          />
        ) : (
          <motion.section layout className="way main-way">
            <Users size={26} />
            <h2>Create a Huddle space</h2>
            <p>Add the people you usually ask: family, friends, a neighbour. As many as you like, for any kind of task.</p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setCreating(true);
              }}
            >
              Create a space
            </button>
          </motion.section>
        )}
        <section className="way">
          <FlaskConical size={26} />
          <h2>Try the demo</h2>
          <p>A ready-made family with tasks already under way. The people are made up and answer by themselves. Nothing is sent.</p>
          {demo.error && <Alert>{demo.error}</Alert>}
          <div className="row">
            {oldDemo && (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  open(oldDemo.id);
                }}
              >
                Continue
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost"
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
    </div>
  );
}

function NewSpace({ guest, onCancel }: { guest: boolean; onCancel: () => void }) {
  const { busy, error, run } = useAction();
  const [name, setName] = useState('');
  const [mode, setMode] = useState<'practice' | 'live'>('practice');
  const [phone, setPhone] = useState('');
  const submit = (e: SyntheticEvent) => {
    e.preventDefault();
    run(async () => {
      open((await spaces.create({ name, live: mode === 'live', phone })).id, 'people');
    });
  };
  return (
    <motion.form layout className="way main-way" onSubmit={submit}>
      <h2>Create a Huddle space</h2>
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
          {busy ? 'Creating…' : 'Create and add people'}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </motion.form>
  );
}
