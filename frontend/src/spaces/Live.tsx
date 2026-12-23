import { Check, MessageSquare, Phone, Plus, UserRound } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef } from 'react';
import { clock } from '../lib/time';
import { Avatar } from '../ui/bits';
import { Alert } from '../ui/fields';
import type { Actions, SpaceView } from './data';
import { useAction } from './parts';
import { COLOR } from './colors';
import { conversation, STEPS, storyOf } from './situation';
import type { PersonState, Situation } from './situation';

// The live side of the screen: what was asked, how far it got, the call as it is spoken,
// and what happened, one plain sentence at a time.

interface DetailProps {
  view: SpaceView;
  actions: Actions;
  s: Situation;
  states: Map<string, PersonState>;
  focus: string | null;
  onFocus: (id: string) => void;
  onProfile: (id: string) => void;
  /** Where the steps of a request are, to choose someone by hand. */
  onTasks: () => void;
}

interface Props extends Omit<DetailProps, 's'> {
  list: Situation[];
  shown: Situation | null;
  onShow: (id: string) => void;
  onAdd: (() => void) | null;
}

const nameIn = (view: SpaceView, id: string | null) => (id === view.me ? 'You' : (view.members.find((m) => m.id === id)?.name ?? 'Someone'));

/** Beside the town: what is going on right now, and the one you are looking at, in full. */
export function Live({ view, list, shown, onShow, onAdd, ...rest }: Props) {
  const open = list.filter((s) => s.open);
  const rows = open.length > 0 ? open : list.slice(0, 3);
  return (
    <aside className="live" aria-label="What is happening">
      {rows.length > 1 && (
        <div className="live-list" role="tablist" aria-label="Requests">
          {rows.slice(0, 5).map((s) => (
            <RequestRow key={s.id} view={view} s={s} on={s.id === shown?.id} onClick={() => {
              onShow(s.id);
            }} />
          ))}
        </div>
      )}
      {shown ? <Detail view={view} s={shown} {...rest} /> : <Quiet view={view} onAdd={onAdd} />}
    </aside>
  );
}

/** One request in a list: where it stands, and how far it got. */
export function RequestRow({ view, s, on, onClick }: { view: SpaceView; s: Situation; on: boolean; onClick: () => void }) {
  const tone = !s.open ? 'over' : s.stuck || s.draft ? 'stuck' : 'open';
  return (
    <button type="button" role="tab" aria-selected={on} className={`request-row ${tone} ${on ? 'on' : ''}`} onClick={onClick}>
      <i className="request-dot" />
      <span className="request-text">
        <b>{s.title}</b>
        <small>
          {nameIn(view, s.from)} · {s.status}
        </small>
      </span>
      <span className="request-steps" aria-label={`${String(s.step + 1)} of ${String(STEPS.length)}`}>
        {STEPS.map((label, i) => (
          <i key={label} className={i <= s.step ? 'past' : ''} />
        ))}
      </span>
    </button>
  );
}

/** Nothing is going on: how to start something. */
function Quiet({ view, onAdd }: { view: SpaceView; onAdd: (() => void) | null }) {
  const alone = view.members.length < 2;
  return (
    <div className="live-head quiet">
      <p className="live-kicker">
        <span className="live-dot calm" /> All quiet
      </p>
      <h2>{alone ? 'Now add your people' : 'Nothing needs anyone right now'}</h2>
      <p className="live-status">
        {alone
          ? 'Everyone you add gets a house in the town. When Huddle calls them, you see them answer, and walk over when they help.'
          : view.number && view.live
            ? `Call or text ${view.number} and say what you need. Huddle finds who can help, and you watch it happen here.`
            : 'When someone calls Huddle and asks for help, you see it here as it happens: who Huddle calls, what they say, and who is on the way.'}
      </p>
      {alone && onAdd && (
        <div className="live-actions">
          <button type="button" className="btn btn-primary btn-small" onClick={onAdd}>
            <Plus size={14} /> Add a person
          </button>
        </div>
      )}
    </div>
  );
}

/** One request in full: what was asked, how far it got, who takes part, the call, and what happened. */
export function Detail({ view, actions, s, states, focus, onFocus, onProfile, onTasks }: DetailProps) {
  const involved = view.members.filter((m) => states.get(m.id)?.involved);
  const shownFocus = focus && involved.some((m) => m.id === focus) ? focus : (involved[0]?.id ?? null);
  return (
    <>
      <Header view={view} actions={actions} s={s} from={nameIn(view, s.from)} onTasks={onTasks} />
      {involved.length > 0 && (
        <div className="live-people" role="tablist" aria-label="People in this">
          {involved.map((m) => {
            const state = states.get(m.id);
            if (!state) return null;
            return (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={shownFocus === m.id}
                className={shownFocus === m.id ? 'on' : ''}
                style={{ '--state': COLOR[state.kind] } as React.CSSProperties}
                onClick={() => {
                  onFocus(m.id);
                }}
              >
                <Avatar name={m.name} size={26} />
                <span>
                  <b>{nameIn(view, m.id)}</b>
                  <small>{state.line}</small>
                </span>
              </button>
            );
          })}
        </div>
      )}
      {shownFocus && (
        <Conversation
          view={view}
          actions={actions}
          member={shownFocus}
          s={s}
          state={states.get(shownFocus) ?? null}
          name={nameIn(view, shownFocus)}
          onProfile={onProfile}
        />
      )}
      <Story view={view} s={s} />
    </>
  );
}

function Header({ view, actions, s, from, onTasks }: { view: SpaceView; actions: Actions; s: Situation; from: string; onTasks: () => void }) {
  const { busy, error, run } = useAction();
  return (
    <div className="live-head">
      <p className="live-kicker">
        <span className={`live-dot ${s.open ? '' : 'calm'}`} />
        {s.open ? 'Live' : 'Sorted'} · {clock(s.startedAt, view.timeZone)} · from {from}
      </p>
      <h2>{s.title}</h2>
      {s.ask && <blockquote>“{s.ask}”</blockquote>}
      <ol className={`live-steps ${s.stuck ? 'stuck' : ''}`} aria-label="Progress">
        {STEPS.map((label, i) => (
          <li key={label} className={i < s.step ? 'past' : i === s.step ? 'now' : ''}>
            <i>{i < s.step && <Check size={10} strokeWidth={3} />}</i>
            <span>{label}</span>
          </li>
        ))}
      </ol>
      <p className={`live-status ${s.stuck ? 'bad' : ''}`}>{s.status}</p>
      {error && <Alert>{error}</Alert>}
      {s.draft && view.isOwner && (
        <div className="live-actions">
          <button
            type="button"
            className="btn btn-primary btn-small"
            disabled={busy}
            onClick={() => {
              run(() => actions.startPlan(s.id));
            }}
          >
            Start asking
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-small"
            disabled={busy}
            onClick={() => {
              run(() => actions.dropPlan(s.id));
            }}
          >
            Drop it
          </button>
        </div>
      )}
      {s.stuck && (
        <div className="live-actions">
          <button type="button" className="btn btn-primary btn-small" onClick={onTasks}>
            Choose someone
          </button>
        </div>
      )}
    </div>
  );
}

interface ConversationProps {
  view: SpaceView;
  actions: Actions;
  member: string;
  s: Situation | null;
  state: PersonState | null;
  name: string;
  onProfile: (id: string) => void;
}

/** The call or texts with one person, as they happen. */
function Conversation({ view, actions, member, s, state, name, onProfile }: ConversationProps) {
  const lines = conversation(view, member, s);
  const list = useRef<HTMLOListElement>(null);
  const last = lines.at(-1)?.id;
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: 'smooth' });
  }, [last]);
  const live = state?.kind === 'on-call';
  const who = view.members.find((m) => m.id === member);

  return (
    <section className="live-call" aria-label={`With ${name}`}>
      <header>
        <span className={`live-call-badge ${live ? 'on' : ''}`} style={{ '--state': state ? COLOR[state.kind] : '#cfc6b8' } as React.CSSProperties}>
          {live ? <Phone size={13} /> : <MessageSquare size={13} />}
          {live ? 'On the phone now' : state?.line ?? 'Messages'}
        </span>
        <button
          type="button"
          className="hud-icon small"
          title={`${name}: profile`}
          aria-label={`${name}: profile`}
          onClick={() => {
            onProfile(member);
          }}
        >
          <UserRound size={15} />
        </button>
      </header>
      <h3>
        Huddle <span>and</span> {name}
      </h3>
      {lines.length === 0 ? (
        <p className="live-empty">
          {view.isOwner || member === view.me
            ? 'Nothing said yet. Calls and texts with them show up here word for word.'
            : 'Only the person who made this space can read other people’s calls.'}
        </p>
      ) : (
        <ol className="live-lines" ref={list}>
          <AnimatePresence initial={false}>
            {lines.map((m) => (
              <motion.li
                key={m.id}
                className={m.from === 'huddle' ? 'from-huddle' : 'from-them'}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25 }}
              >
                <p>{m.text}</p>
                <small>
                  {m.from === 'huddle' ? 'Huddle' : (who?.name ?? name)} · {m.channel === 'call' ? 'call' : m.channel === 'text' ? 'text' : 'app'} · {clock(m.at, view.timeZone)}
                </small>
              </motion.li>
            ))}
          </AnimatePresence>
          {live && (
            <li className="from-them typing" aria-label="Listening">
              <i />
              <i />
              <i />
            </li>
          )}
        </ol>
      )}
      {state?.task && <Answer view={view} actions={actions} member={member} state={state} name={name} />}
    </section>
  );
}

/** In practice the owner plays everyone's phone. In a live space you answer only for yourself. */
function Answer({ view, actions, member, state, name }: { view: SpaceView; actions: Actions; member: string; state: PersonState; name: string }) {
  const { busy, error, run } = useAction();
  const task = state.task;
  const may = member === view.me || (!view.live && view.isOwner);
  if (!task || !may) return null;
  const as = member === view.me ? '' : ` as ${name}`;
  const buttons: { label: string; primary?: boolean; act: () => Promise<unknown> }[] = [];
  if (state.kind === 'ringing' || state.kind === 'texted' || state.kind === 'on-call') {
    if (task.status === 'asking') {
      buttons.push({ label: `Yes, there in 10 min${as}`, primary: true, act: () => actions.answer(task.id, member, 'yes', 10) });
      buttons.push({ label: 'Yes', act: () => actions.answer(task.id, member, 'yes') });
      buttons.push({ label: 'Say no', act: () => actions.answer(task.id, member, 'no') });
    }
  } else if (state.kind === 'coming' || state.kind === 'yes') {
    buttons.push({ label: `I’m there${as}`, primary: true, act: () => actions.here(task.id, member) });
    buttons.push({ label: 'It’s done', act: () => actions.done(task.id, member) });
  } else if (state.kind === 'there') {
    buttons.push({ label: `It’s done${as}`, primary: true, act: () => actions.done(task.id, member) });
  }
  if (buttons.length === 0) return null;
  return (
    <div className="live-answer">
      {error && <Alert>{error}</Alert>}
      <small>{member === view.me ? task.title : `Practice: answer for ${name}`}</small>
      <div>
        {buttons.map((b) => (
          <button
            key={b.label}
            type="button"
            className={`btn btn-small ${b.primary ? 'btn-primary' : 'btn-ghost'}`}
            disabled={busy}
            onClick={() => {
              run(b.act);
            }}
          >
            {b.label}
          </button>
        ))}
      </div>
    </div>
  );
}

const MARK: Record<string, string> = { request: '•', ask: '↗', yes: '✓', no: '✕', here: '◉', done: '★', problem: '!', info: '·', join: '+', workflow: '↻' };

function Story({ view, s }: { view: SpaceView; s: Situation }) {
  const events = storyOf(view, s);
  if (events.length === 0) return null;
  return (
    <details className="live-story" open>
      <summary>What happened</summary>
      <ol>
        {events.map((e) => (
          <li key={e.id} className={`event-${e.type}`}>
            <time>{clock(e.at, view.timeZone)}</time>
            <i aria-hidden="true">{MARK[e.type] ?? '·'}</i>
            <span>{e.text}</span>
          </li>
        ))}
      </ol>
    </details>
  );
}
