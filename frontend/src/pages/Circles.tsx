import { motion } from 'motion/react';
import { ArrowUpRight, Plus, Users, Workflow } from 'lucide-react';
import { useState } from 'react';
import type { SyntheticEvent } from 'react';
import { api, messageOf } from '../lib/api';
import { useData } from '../lib/live';
import { go, href } from '../lib/route';
import { timeAgo, useNow } from '../lib/time';
import type { CircleSummary } from '../lib/types';
import { Loading, Pulse } from '../ui/bits';
import { Alert } from '../ui/fields';

export function Circles() {
  const { data, error } = useData(api.circles, 'circles', null);
  const [creating, setCreating] = useState(false);

  if (!data) return error ? <Alert>{error}</Alert> : <Loading />;

  return (
    <div className="page">
      <motion.header className="hero" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
        <p className="eyebrow">Your circles</p>
        <h1>
          One call. <em>The right person</em> handles it.
        </h1>
        <p className="lede">
          A circle is one person you look after and the people who help them. Set it up in four steps: who it&apos;s for, who
          helps, what Huddle should do, and then watch it work.
        </p>
      </motion.header>

      <div className="circle-grid">
        {data.map((circle, i) => (
          <CircleCard key={circle.id} circle={circle} index={i} />
        ))}
        {creating ? (
          <NewCircle
            onCancel={() => {
              setCreating(false);
            }}
          />
        ) : (
          <motion.button
            type="button"
            className="circle-card circle-new"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: data.length * 0.06 }}
            onClick={() => {
              setCreating(true);
            }}
          >
            <span className="circle-new-icon">
              <Plus size={22} />
            </span>
            <strong>New circle</strong>
            <span>For a parent, grandparent, or anyone you look after.</span>
          </motion.button>
        )}
      </div>
    </div>
  );
}

const STEP_NAMES = ['Info', 'People', 'Workflows'] as const;

function CircleCard({ circle, index }: { circle: CircleSummary; index: number }) {
  const now = useNow();
  const done = [circle.setup.info, circle.setup.people, circle.setup.workflows];
  const next = done.findIndex((d) => !d);
  const step = (['info', 'people', 'workflows'] as const)[next] ?? 'activity';
  return (
    <motion.a
      className={circle.live ? 'circle-card is-live' : 'circle-card'}
      href={href({ page: 'circle', id: circle.id, step, workflow: null })}
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.06 }}
      whileHover={{ y: -3 }}
    >
      <div className="circle-card-top">
        <h2>{circle.name}</h2>
        <ArrowUpRight size={18} className="circle-card-arrow" />
      </div>
      <p className="circle-card-for">
        {circle.parent ? (
          <>
            For <strong>{circle.parent.address}</strong> · {circle.parent.city}
          </>
        ) : (
          'Nobody added yet'
        )}
      </p>

      {circle.live ? (
        <p className="circle-card-live">
          <Pulse tone="red" /> {circle.live.summary}
        </p>
      ) : next === -1 ? (
        <p className="circle-card-last">{circle.lastRun ? `${circle.lastRun.summary} · ${timeAgo(circle.lastRun.at, now)}` : 'Ready. Nothing has happened yet.'}</p>
      ) : (
        <p className="circle-card-last">Next: {STEP_NAMES[next]?.toLowerCase()}</p>
      )}

      <div className="circle-card-foot">
        <div className="progress" aria-label={`${done.filter(Boolean).length} of 3 steps done`}>
          {done.map((d, i) => (
            <span key={STEP_NAMES[i]} className={d ? 'on' : ''} />
          ))}
        </div>
        <span className="meta">
          <Users size={14} /> {circle.people}
        </span>
        <span className="meta">
          <Workflow size={14} /> {circle.workflowsOn} on
        </span>
      </div>
    </motion.a>
  );
}

function NewCircle({ onCancel }: { onCancel: () => void }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = (e: SyntheticEvent) => {
    e.preventDefault();
    setBusy(true);
    api
      .createCircle(name)
      .then(({ id }) => {
        go({ page: 'circle', id, step: 'info', workflow: null });
      })
      .catch((err: unknown) => {
        setError(messageOf(err));
        setBusy(false);
      });
  };

  return (
    <motion.form className="circle-card circle-create" onSubmit={submit} initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }}>
      <p className="eyebrow">New circle</p>
      <label className="field">
        <span className="field-label">Name it</span>
        <input
          value={name}
          placeholder="Papa's circle"
          autoFocus
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
      </label>
      {error && <Alert>{error}</Alert>}
      <div className="row">
        <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>
          {busy ? 'Creating…' : 'Create circle'}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </motion.form>
  );
}
