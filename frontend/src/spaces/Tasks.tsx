import { AnimatePresence, motion } from 'motion/react';
import { Check, CircleAlert, Clock, Hourglass, MessageSquare, Phone, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { timeAgo, useNow } from '../lib/time';
import { Avatar } from '../ui/bits';
import { Alert } from '../ui/fields';
import { askedOf, clock, nameOf, sortTasks } from './data';
import type { Actions, SpaceView, TaskView } from './data';
import { useAction } from './parts';

interface Props {
  view: SpaceView;
  actions: Actions;
  onPerson: (id: string) => void;
}

/** Everything in progress. What needs this person comes first. */
export function Tasks({ view, actions, onPerson }: Props) {
  const { drafts, mine, moving, later, done } = sortTasks(view);
  const card = (task: TaskView) => <TaskCard key={task.id} task={task} view={view} actions={actions} onPerson={onPerson} />;
  const nothing = drafts.length + mine.length + moving.length + later.length === 0;

  return (
    <div className="tasks">
      {(drafts.length > 0 || mine.length > 0) && (
        <Group title="Needs you" count={drafts.length + mine.length} strong>
          {view.isOwner && drafts.map((plan) => <DraftCard key={plan.id} plan={plan} view={view} actions={actions} />)}
          {!view.isOwner && drafts.map((plan) => <WaitingPlan key={plan.id} title={plan.title} />)}
          {mine.map(card)}
        </Group>
      )}
      {moving.length > 0 && (
        <Group title="Under way" count={moving.length}>
          {moving.map(card)}
        </Group>
      )}
      {later.length > 0 && (
        <Group title="Waiting its turn" count={later.length}>
          {later.map(card)}
        </Group>
      )}
      {nothing && (
        <div className="tasks-empty">
          <strong>Nothing open</strong>
          <p>Write what needs to happen below. Huddle asks the right person and shows their answer here.</p>
        </div>
      )}
      {done.length > 0 && (
        <Group title="Done since yesterday" count={done.length}>
          {done.map((task) => (
            <motion.div layout key={task.id} className="done-line">
              <Check size={15} />
              <span>{task.title}</span>
              <small>
                {nameOf(view, task.doneBy)}, {task.doneAt && clock(task.doneAt, view.timeZone)}
              </small>
            </motion.div>
          ))}
        </Group>
      )}
    </div>
  );
}

function Group({ title, count, strong, children }: { title: string; count: number; strong?: boolean; children: ReactNode }) {
  return (
    <section className={strong ? 'task-group strong' : 'task-group'}>
      <h3>
        {title} <span>{count}</span>
      </h3>
      <AnimatePresence initial={false} mode="popLayout">
        {children}
      </AnimatePresence>
    </section>
  );
}

const move = {
  layout: true,
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, scale: 0.97 },
  transition: { duration: 0.22 },
} as const;

function WaitingPlan({ title }: { title: string }) {
  return (
    <motion.div {...move} className="task-card">
      <strong>{title}</strong>
      <p className="task-line">Waiting for approval from whoever made this space.</p>
    </motion.div>
  );
}

/** A plan from Huddle. Nobody is contacted until it is approved. */
function DraftCard({ plan, view, actions }: { plan: { id: string; title: string; tasks: TaskView[] }; view: SpaceView; actions: Actions }) {
  const { busy, error, run } = useAction();
  const from = plan.tasks[0]?.requestedBy ?? null;
  return (
    <motion.div {...move} className="task-card draft">
      <span className="task-tag">Huddle’s plan{from && from !== view.me ? `, asked by ${nameOf(view, from)}` : ''}</span>
      <strong>{plan.title}</strong>
      <ol className="plan-steps">
        {plan.tasks.map((t) => (
          <li key={t.id}>
            <span>{t.title}</span>
            <small>
              Ask {t.people.map((id) => nameOf(view, id)).join(', then ')}
              {t.due && `, by ${clock(t.due, view.timeZone)}`}
              {t.after.length > 0 && `, after “${view.tasks.find((x) => x.id === t.after[0])?.title ?? ''}”`}
            </small>
            {plan.tasks.length > 1 && (
              <button
                type="button"
                className="icon-button small"
                aria-label={`Leave out: ${t.title}`}
                title="Leave this out"
                onClick={() => {
                  run(() => actions.dropTask(t.id));
                }}
              >
                <X size={13} />
              </button>
            )}
          </li>
        ))}
      </ol>
      {error && <Alert>{error}</Alert>}
      <div className="task-actions">
        <button
          type="button"
          className="btn btn-primary btn-small"
          disabled={busy}
          onClick={() => {
            run(() => actions.startPlan(plan.id));
          }}
        >
          Approve and ask them
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-small"
          disabled={busy}
          onClick={() => {
            run(() => actions.dropPlan(plan.id));
          }}
        >
          Not now
        </button>
      </div>
    </motion.div>
  );
}

export function TaskCard({ task, view, actions, onPerson }: Props & { task: TaskView }) {
  const now = useNow();
  const { busy, error, run } = useAction();
  const [choosing, setChoosing] = useState(false);
  const asked = askedOf(task);
  const person = task.holder ?? asked;
  const plays = view.isOwner && !view.live;
  const canDecide = view.isOwner || task.requestedBy === view.me;
  const lastTry = task.tries.at(-1);
  const isMine = person === view.me;

  const line = (() => {
    if (task.status === 'asking' && asked && lastTry) {
      const how = isMine ? 'Can you do this?' : lastTry.channel === 'call' ? `Calling ${nameOf(view, asked)}` : `Asked ${nameOf(view, asked)}`;
      return { icon: lastTry.channel === 'call' ? <Phone size={14} /> : <MessageSquare size={14} />, text: `${how} · ${timeAgo(lastTry.at, now)}` };
    }
    if (task.status === 'accepted') return { icon: <Check size={14} />, text: isMine ? 'You said you’d do this' : `${nameOf(view, person)} said yes` };
    if (task.status === 'stuck') return { icon: <CircleAlert size={14} />, text: task.problem ?? 'Nobody can do this yet' };
    return { icon: <Hourglass size={14} />, text: task.problem ?? 'Waiting' };
  })();

  const act = (label: string, work: () => Promise<unknown>, primary = false) => (
    <button
      type="button"
      className={primary ? 'btn btn-primary btn-small' : 'btn btn-ghost btn-small'}
      disabled={busy}
      onClick={() => {
        run(work);
      }}
    >
      {label}
    </button>
  );
  const options = view.members.filter((m) => m.status === 'joined' && m.id !== person);

  return (
    <motion.article {...move} className={`task-card is-${task.status}${task.late ? ' is-late' : ''}`}>
      <div className="task-head">
        {person && (
          <button
            type="button"
            className="task-person"
            aria-label={`Show ${nameOf(view, person)}`}
            onClick={() => {
              onPerson(person);
            }}
          >
            <Avatar name={view.members.find((m) => m.id === person)?.name ?? '?'} size={32} />
          </button>
        )}
        <div>
          <strong>{task.title}</strong>
          <p className="task-line">
            {line.icon} {line.text}
          </p>
        </div>
        {canDecide && (
          <button
            type="button"
            className="icon-button small quiet"
            aria-label={`Drop the task: ${task.title}`}
            title="Drop this task"
            disabled={busy}
            onClick={() => {
              run(() => actions.dropTask(task.id));
            }}
          >
            <Trash2 size={14} />
          </button>
        )}
      </div>
      {task.details && <p className="task-details">{task.details}</p>}
      {task.due && (
        <p className="task-due">
          <Clock size={13} /> {task.late ? 'Was due' : 'By'} {clock(task.due, view.timeZone)}
        </p>
      )}
      {error && <Alert>{error}</Alert>}

      <div className="task-actions">
        {asked && isMine && (
          <>
            {act('Yes, I’ll do it', () => actions.answer(task.id, asked, 'yes'), true)}
            {act('I can’t', () => actions.answer(task.id, asked, 'no'))}
          </>
        )}
        {asked && !isMine && plays && (
          <>
            <small>Answer as {nameOf(view, asked)}:</small>
            {act('Yes', () => actions.answer(task.id, asked, 'yes'))}
            {act('No', () => actions.answer(task.id, asked, 'no'))}
            {act('No answer', () => actions.answer(task.id, asked, 'silence'))}
          </>
        )}
        {task.status === 'accepted' && person && (isMine || plays || canDecide) && (
          <>
            {act('Mark as done', () => actions.done(task.id, plays ? person : view.me), isMine)}
            {isMine && act('I can’t after all', () => actions.answer(task.id, person, 'no'))}
          </>
        )}
        {canDecide && task.status !== 'waiting' && !(isMine && asked) && (
          <button
            type="button"
            className={task.status === 'stuck' ? 'btn btn-primary btn-small' : 'btn btn-text btn-small'}
            aria-expanded={choosing}
            onClick={() => {
              setChoosing((c) => !c);
            }}
          >
            {task.status === 'stuck' ? 'Choose who to ask' : 'Ask someone else'}
          </button>
        )}
      </div>
      {choosing && (
        <div className="pills choose">
          {options.map((m) => (
            <button
              key={m.id}
              type="button"
              className="pill"
              disabled={busy}
              title={m.skills.join(', ')}
              onClick={() => {
                run(
                  () => actions.askPerson(task.id, m.id),
                  () => {
                    setChoosing(false);
                  },
                );
              }}
            >
              <span className={m.available ? 'dot free' : 'dot'} /> {m.id === view.me ? 'I’ll take it' : m.name}
            </button>
          ))}
        </div>
      )}
    </motion.article>
  );
}
