import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown, CircleDot, History, Workflow } from 'lucide-react';
import { useState } from 'react';
import { api, messageOf } from '../lib/api';
import { LIVE_STATUS, RUN_STATUS, runType } from '../lib/labels';
import { useData } from '../lib/live';
import { href } from '../lib/route';
import { clock, dayName, timeAgo, useNow } from '../lib/time';
import type { CircleDetail, LiveIncident, RunView, TimelineEvent } from '../lib/types';
import { Avatar, Empty, Loading, Pulse } from '../ui/bits';
import { useShowInWorld } from '../world/focus';
import { Alert } from '../ui/fields';

const BUILT_IN = 'built-in';

export function Activity({ circle, workflow }: { circle: CircleDetail; workflow: string | null }) {
  const { data, error, reload } = useData(() => api.activity(circle.id), `activity:${circle.id}`, circle.id);
  const now = useNow();
  const zone = circle.parent.timeZone;
  const names = new Map(circle.people.map((p) => [p.id, p.name]));

  if (!data) return error ? <Alert>{error}</Alert> : <Loading />;

  const workflows = new Map<string, string>();
  for (const run of data.runs) workflows.set(run.workflow?.id ?? BUILT_IN, run.workflow?.name ?? 'Built-in rule');
  const runs = workflow ? data.runs.filter((r) => (r.workflow?.id ?? BUILT_IN) === workflow) : data.runs;
  const finished = data.runs.filter((r) => r.status === 'done').length;
  const open = data.runs.filter((r) => r.status !== 'done' && r.status !== 'cancelled').length;

  const filter = (id: string | null) => href({ page: 'circle', id: circle.id, step: 'activity', workflow: id });

  return (
    <div className="stack">
      <div className="step-intro">
        <h2>What happened</h2>
        <p>Every run of every workflow: who Huddle called, who said yes, what was said, and how it ended.</p>
      </div>

      {data.live && <LiveCard live={data.live} names={names} now={now} />}

      <div className="stats">
        <div>
          <strong>{data.runs.length}</strong>
          <span>Runs</span>
        </div>
        <div>
          <strong>{open}</strong>
          <span>Open</span>
        </div>
        <div>
          <strong>{finished}</strong>
          <span>Done</span>
        </div>
      </div>

      {workflows.size > 0 && (
        <nav className="filters" aria-label="Filter by workflow">
          <a href={filter(null)} className={workflow === null ? 'on' : ''}>
            All
          </a>
          {[...workflows].map(([id, name]) => (
            <a key={id} href={filter(id)} className={workflow === id ? 'on' : ''}>
              {name}
            </a>
          ))}
        </nav>
      )}

      {runs.length === 0 ? (
        <Empty
          icon={<History size={22} />}
          title={workflow ? 'This workflow hasn’t run yet' : 'Nothing has happened yet'}
          text={`When ${circle.parent.address || 'they'} call${circle.parent.address ? 's' : ''} the Huddle number, or a timed workflow runs, it shows up here live.`}
        />
      ) : (
        <div className="runs">
          {runs.map((run, i) => {
            const day = dayName(run.createdAt, zone, now);
            const previous = runs[i - 1];
            const newDay = !previous || dayName(previous.createdAt, zone, now) !== day;
            return (
              <div key={run.id}>
                {newDay && <p className="day">{day}</p>}
                <RunRow circle={circle} run={run} names={names} onChanged={reload} />
              </div>
            );
          })}
        </div>
      )}

      {data.log.length > 0 && (
        <section className="log">
          <h3>Circle changes</h3>
          <ul>
            {data.log.map((event) => (
              <li key={event.id}>
                <span>{withoutSomeone(event.text)}</span>
                <time dateTime={event.at}>{timeAgo(event.at, now)}</time>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function LiveCard({ live, names, now }: { live: LiveIncident; names: Map<string, string>; now: Date }) {
  const step = live.steps[live.currentStep] ?? [];
  return (
    <motion.section className="live-card" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }}>
      <div className="live-card-head">
        <Pulse tone="red" />
        <span className="eyebrow">{live.kind === 'emergency' ? 'Emergency, live' : 'Live call'}</span>
        <span className="meta">started {timeAgo(live.startedAt, now)}</span>
      </div>
      <h3>{live.summary}</h3>
      <p className="live-card-state">{LIVE_STATUS[live.status]}</p>
      <div className="ringing">
        {step.map((id) => {
          const name = names.get(id) ?? id;
          const ringing = live.ringing.includes(id);
          const claimed = live.claimedBy === id;
          return (
            <span key={id} className={claimed ? 'ring claimed' : ringing ? 'ring ringing' : 'ring'}>
              <Avatar name={name} size={26} />
              {name}
              <small>{claimed ? 'said yes' : ringing ? 'ringing' : 'waiting'}</small>
            </span>
          );
        })}
      </div>
    </motion.section>
  );
}

function RunRow({ circle, run, names, onChanged }: { circle: CircleDetail; run: RunView; names: Map<string, string>; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const show = useShowInWorld();
  const zone = circle.parent.timeZone;
  const type = runType(run.type);
  const status = RUN_STATUS[run.status];
  const Icon = type.icon;
  const owner = run.owner ? (names.get(run.owner) ?? run.owner) : null;
  const isOpen = run.status !== 'done' && run.status !== 'cancelled';

  const markDone = () => {
    api
      .markDone(circle.id, run.id)
      .then(onChanged)
      .catch((err: unknown) => {
        setError(messageOf(err));
      });
  };

  return (
    <article className={open ? `run open tone-${status.tone}` : `run tone-${status.tone}`}>
      <button
        type="button"
        className="run-head"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          show(open ? null : { kind: 'run', run });
        }}
      >
        <span className={`run-icon type-${run.type}`}>
          <Icon size={17} />
        </span>
        <span className="run-main">
          <strong>{run.summary}</strong>
          <span className="meta-line">
            <span className="tag">
              <Workflow size={11} /> {run.workflow?.name ?? 'Built-in rule'}
            </span>
            <span>{type.label}</span>
            {run.item && <span>{run.item}</span>}
            {owner && <span>· {owner}</span>}
          </span>
        </span>
        <span className={`status-pill tone-${status.tone}`}>
          {status.tone === 'live' ? <Pulse tone="red" /> : status.tone === 'done' ? <Check size={12} /> : <CircleDot size={12} />}
          {status.label}
        </span>
        <time className="run-time" dateTime={run.createdAt}>
          {clock(run.createdAt, zone)}
        </time>
        <ChevronDown size={16} className="run-chevron" />
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div className="run-body" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}>
            <div className="run-body-inner">
              <div>
                <h4>Steps</h4>
                {run.events.length === 0 ? <p className="muted">No steps recorded.</p> : <Events events={run.events} zone={zone} />}
              </div>
              <div>
                <h4>The call</h4>
                {run.conversation.length === 0 ? (
                  <p className="muted">No call for this run.</p>
                ) : (
                  <div className="transcript">
                    {run.conversation.map((line) => (
                      <p key={line.id} className={`bubble bubble-${line.speaker}`}>
                        <small>{line.speaker === 'huddle' ? 'Huddle' : circle.parent.address}</small>
                        {line.text}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            </div>
            {(isOpen || error) && (
              <footer className="run-foot">
                {error && <Alert>{error}</Alert>}
                {isOpen && (
                  <button type="button" className="btn btn-primary btn-small" onClick={markDone}>
                    <Check size={14} /> Mark done
                  </button>
                )}
              </footer>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </article>
  );
}

function Events({ events, zone }: { events: TimelineEvent[]; zone: string }) {
  return (
    <ol className="events">
      {events.map((event) => (
        <li key={event.id} className={`event event-${event.type}`}>
          <time dateTime={event.at}>{clock(event.at, zone, true)}</time>
          <span>{event.text}</span>
        </li>
      ))}
    </ol>
  );
}

/** The page has no sign-in per person, so changes say what happened, not "Someone did it". */
function withoutSomeone(text: string): string {
  const rest = /^Someone (.+)$/.exec(text)?.[1];
  return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : text;
}
