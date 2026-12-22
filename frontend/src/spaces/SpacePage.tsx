import { ArrowUp, ChevronsUpDown, ListPlus, ListTodo, LogOut, Mic, Plus, Settings, Workflow, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { lazy, Suspense, useMemo, useState } from 'react';
import { Live } from './Live';
import { focusOf, situations, stateOf } from './situation';
import type { PersonState } from './situation';
import type { HuddleState } from './Stage';
import type { SyntheticEvent } from 'react';
import type { Me } from '../lib/api';
import { go, href } from '../lib/route';
import type { SpaceTab } from '../lib/route';
import { timeAgo, useNow } from '../lib/time';
import { Avatar, Loading, Sheet, Toggle } from '../ui/bits';
import { Alert, Field } from '../ui/fields';
import { CallPanel } from './CallPanel';
import { actionsFor, planFrom, sortTasks, useSpace } from './data';
import type { Actions, PlanStep, SpaceView } from './data';
import { PeoplePicker, TimeInput, useAction } from './parts';
import { AddPerson, People, PersonSheet } from './People';
import { Tasks } from './Tasks';
import { Workflows } from './Workflows';
import type { Drafts, Editing } from './Workflows';
import './spaces.css';
import './hud.css';

// 3D is big, so it comes after everything else is already on the screen.
const Stage = lazy(() => import('./Stage'));


interface SpacePageProps {
  id: string;
  tab: SpaceTab;
  me: Me;
  onLogOut: () => void;
}

export function SpacePage({ id, tab, me, onLogOut }: SpacePageProps) {
  const { view, connected, gone } = useSpace(id);
  const actions = useMemo(() => actionsFor(id), [id]);
  const [person, setPerson] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [calling, setCalling] = useState(false);
  const [drafts, setDrafts] = useState<Drafts>({});
  const [settings, setSettings] = useState(false);
  const [panel, setPanel] = useState(false);
  const [shownId, setShownId] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [profile, setProfile] = useState<string | null>(null);
  // Every second, so the time until someone gets there counts down.
  const now = useNow(1000);

  if (gone) {
    return (
      <div className="space-gone">
        <h1>This space is gone</h1>
        <p>{gone}</p>
        <a className="btn btn-primary" href={href({ page: 'spaces' })}>
          Back to your spaces
        </a>
      </div>
    );
  }
  if (!view) return <Loading label="Opening the space" />;

  const onlyMe = view.members.length < 2;
  const { drafts: plans, mine } = sortTasks(view);
  const waiting = plans.length + mine.length;
  const open = view.tasks.filter((t) => t.status !== 'done' && t.status !== 'cancelled').length;
  const add =
    view.isOwner && !view.demo
      ? () => {
          setAdding(true);
        }
      : null;

  const list = situations(view, now);
  const shown = list.find((x) => x.id === shownId) ?? list.find((x) => x.open) ?? null;
  const states = new Map<string, PersonState>(view.members.map((m) => [m.id, stateOf(view, m, shown, now)]));
  const autoFocus = focusOf(view, shown, states);
  // What you clicked stays open while it takes part; otherwise it follows the conversation.
  const focus = focusId && (!shown || states.get(focusId)?.involved) ? focusId : autoFocus;
  const huddle = huddleOf(view, states, shown?.status ?? null, focus, now);

  const openTab = (next: SpaceTab) => {
    go({ page: 'space', id, tab: next });
  };

  return (
    <div className={`hud on-${tab} ${panel ? 'panel-open' : ''}`}>
      <Suspense fallback={<div className="street-stage street-wait" />}>
        <Stage
          view={view}
          states={states}
          huddle={huddle}
          focus={focus}
          from={shown?.from ?? null}
          onPerson={(id) => {
            setFocusId(id);
          }}
          onHuddle={() => {
            setCalling(true);
          }}
        />
      </Suspense>

      <header className="hud-top">
        <div className="hud-title">
          <a className="hud-space" href={href({ page: 'spaces' })} title="Your other spaces">
            <span className="hud-mark" aria-hidden="true" />
            <strong>{view.name}</strong>
            <ChevronsUpDown size={14} />
          </a>
          <p className="hud-sub">
            <i className={view.live ? 'live' : ''} />
            {view.live ? 'Live' : view.demo ? 'Demo' : 'Practice'} · {view.members.length} {view.members.length === 1 ? 'person' : 'people'}
            {open > 0 && ` · ${open} under way`}
            {!connected && ' · reconnecting…'}
          </p>
          <button
            type="button"
            className={`hud-tasks ${waiting > 0 ? 'hot' : ''} ${panel ? 'on' : ''}`}
            aria-expanded={panel}
            onClick={() => {
              setPanel(!panel);
            }}
          >
            <ListTodo size={15} />
            {waiting > 0 ? `${waiting} ${waiting === 1 ? 'thing needs' : 'things need'} you` : open > 0 ? 'What’s happening' : 'Tasks'}
          </button>
        </div>

        <nav className="hud-nav" aria-label="Parts of this space">
          <a className="hud-faces" href={href({ page: 'space', id, tab: tab === 'people' ? 'world' : 'people' })} title="People" aria-label="People">
            {view.members.slice(0, 5).map((m) => (
              <Avatar key={m.id} name={m.name} size={30} />
            ))}
            {view.members.length > 5 && <b>+{view.members.length - 5}</b>}
          </a>
          <a className={`hud-icon ${tab === 'workflows' ? 'on' : ''}`} href={href({ page: 'space', id, tab: tab === 'workflows' ? 'world' : 'workflows' })} title="Workflows" aria-label="Workflows">
            <Workflow size={17} />
          </a>
          {view.isOwner && (
            <button
              type="button"
              className="hud-icon"
              aria-label="Settings"
              title="Settings"
              onClick={() => {
                setSettings(true);
              }}
            >
              <Settings size={17} />
            </button>
          )}
          {me.guest ? (
            <button type="button" className="hud-pill" onClick={onLogOut}>
              <span className="wide-only">Create an account</span>
              <span className="narrow-only">Sign up</span>
            </button>
          ) : (
            <button type="button" className="hud-icon" title={`${me.name}: log out`} aria-label="Log out" onClick={onLogOut}>
              <LogOut size={16} />
            </button>
          )}
        </nav>
      </header>

      <AnimatePresence>
        {panel && (
          <motion.section
            className="hud-panel"
            aria-label="Tasks"
            initial={{ opacity: 0, x: -24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -24 }}
            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="hud-panel-head">
              <strong>{waiting > 0 ? 'Needs you' : 'What’s happening'}</strong>
              <button
                type="button"
                className="hud-icon small"
                aria-label="Close"
                onClick={() => {
                  setPanel(false);
                }}
              >
                <X size={16} />
              </button>
            </div>
            <div className="hud-scroll">
              {onlyMe ? (
                <div className="first-steps">
                  <h2>Your space is ready. Now invite your people.</h2>
                  <p>Everyone you add stands in the circle around Huddle. When Huddle calls or texts them, you’ll see it happen, read what they say, and see who is on the way.</p>
                  {add && (
                    <button type="button" className="btn btn-primary" onClick={add}>
                      <Plus size={15} /> Add your first person
                    </button>
                  )}
                </div>
              ) : (
                <Tasks view={view} actions={actions} onPerson={setPerson} />
              )}
              <History view={view} />
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {tab === 'world' && (
        <Live
          view={view}
          actions={actions}
          list={list}
          shown={shown}
          onShow={(id) => {
            setShownId(id);
            setFocusId(null);
          }}
          states={states}
          focus={focus}
          onFocus={setFocusId}
          onProfile={setProfile}
          onTasks={() => {
            setPanel(true);
          }}
        />
      )}

      <div className="hud-ask">
        <AskBar
          view={view}
          actions={actions}
          onCall={() => {
            setCalling(true);
          }}
          onWorkflow={(next) => {
            setDrafts((d) => ({ ...d, new: next }));
            openTab('workflows');
          }}
        />
      </div>

      {tab !== 'world' && (
        <div className="hud-overlay" role="dialog" aria-label={tab === 'people' ? 'People' : 'Workflows'}>
          <div className="hud-overlay-head">
            <button
              type="button"
              className="hud-icon"
              aria-label="Close"
              title="Close"
              onClick={() => {
                openTab('world');
              }}
            >
              <X size={17} />
            </button>
          </div>
          <div className={`hud-overlay-body on-${tab}`}>
            {tab === 'people' && <People view={view} onPerson={setPerson} onAdd={add} />}
            {tab === 'workflows' && (
              <Workflows
                view={view}
                actions={actions}
                drafts={drafts}
                onDraft={(key, draft) => {
                  setDrafts((d) => ({ ...d, [key]: draft ?? undefined }));
                }}
              />
            )}
          </div>
        </div>
      )}

      {calling && (
        <CallPanel
          view={view}
          onClose={() => {
            setCalling(false);
          }}
        />
      )}
      <PersonSheet
        view={view}
        actions={actions}
        id={person ?? profile}
        onClose={() => {
          setPerson(null);
          setProfile(null);
        }}
      />
      <Sheet
        open={adding}
        title="Add a person"
        onClose={() => {
          setAdding(false);
        }}
      >
        <div className="sheet-body">
          <AddPerson view={view} actions={actions} />
        </div>
      </Sheet>
      <Sheet
        open={settings}
        title="Settings"
        onClose={() => {
          setSettings(false);
        }}
      >
        <SpaceSettings view={view} actions={actions} />
      </Sheet>
    </div>
  );
}

function History({ view }: { view: SpaceView }) {
  const now = useNow();
  return (
    <details className="history">
      <summary>What happened</summary>
      <ol>
        {view.events.map((e) => (
          <li key={e.id} className={`event-${e.type}`}>
            <span>{e.text}</span>
            <small>{timeAgo(e.at, now)}</small>
          </li>
        ))}
      </ol>
    </details>
  );
}

const EXAMPLES = ['Someone to pick up a parcel today', 'A ride to the airport tomorrow at 9, then water my plants'];

interface AskBarProps {
  view: SpaceView;
  actions: Actions;
  onCall: () => void;
  onWorkflow: (editing: Editing) => void;
}

function AskBar({ view, actions, onCall, onWorkflow }: AskBarProps) {
  const { busy, error, run, setError } = useAction();
  const [text, setText] = useState('');
  const [left, setLeft] = useState<string[]>([]);
  const [byHand, setByHand] = useState(false);

  const submit = (e: SyntheticEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setLeft([]);
    run(async () => {
      const { workflow, notSupported } = await actions.ask(text);
      if (workflow) onWorkflow({ id: null, input: planFrom(workflow, text), left: notSupported });
      else setLeft(notSupported);
      setText('');
    });
  };

  return (
    <>
    <form className="ask-bar" onSubmit={submit}>
      {error && <Alert>{error}</Alert>}
      {left.length > 0 && (
        <div className="alert alert-warn ask-left">
          <span>Huddle couldn’t plan this: {left.join('; ')}</span>
          <button
            type="button"
            className="icon-button small"
            aria-label="Close"
            onClick={() => {
              setLeft([]);
            }}
          >
            <X size={13} />
          </button>
        </div>
      )}
      <div className="ask-line">
        <textarea
          rows={1}
          value={text}
          disabled={busy}
          aria-label="What needs to happen?"
          placeholder={busy ? 'Huddle is thinking…' : `Ask Huddle… ${EXAMPLES[view.tasks.length % 2] ?? ''}`}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
            e.target.style.height = 'auto';
            e.target.style.height = `${String(Math.min(e.target.scrollHeight, 140))}px`;
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) submit(e);
          }}
        />
        <button
          type="button"
          className="ask-icon"
          aria-label="Add a task by hand"
          title="Add a task by hand"
          onClick={() => {
            setByHand(true);
          }}
        >
          <ListPlus size={17} />
        </button>
        <button type="button" className="ask-icon ask-talk" title="Talk to Huddle" aria-label="Talk to Huddle" onClick={onCall}>
          <Mic size={17} />
        </button>
        <button type="submit" className="ask-send" disabled={busy || !text.trim()} aria-label="Ask Huddle" title="Ask Huddle">
          <ArrowUp size={17} />
        </button>
      </div>
    </form>
      <Sheet
        open={byHand}
        title="Add a task"
        onClose={() => {
          setByHand(false);
        }}
      >
        <HandTask
          view={view}
          actions={actions}
          onDone={() => {
            setByHand(false);
          }}
        />
      </Sheet>
    </>
  );
}

function HandTask({ view, actions, onDone }: { view: SpaceView; actions: Actions; onDone: () => void }) {
  const { busy, error, run } = useAction();
  const [step, setStep] = useState<PlanStep>({ title: '', details: '', skill: '', people: [], due: null, after: [] });
  const set = (patch: Partial<PlanStep>) => {
    setStep((s) => ({ ...s, ...patch }));
  };
  return (
    <div className="sheet-body">
      <Field
        label="What has to be done"
        value={step.title}
        autoFocus
        placeholder="Pick up the parcel"
        onChange={(title) => {
          set({ title });
        }}
      />
      <Field
        label="Details they need"
        value={step.details}
        multiline
        placeholder="It’s at the post office on Mill Road."
        onChange={(details) => {
          set({ details });
        }}
      />
      <PeoplePicker
        view={view}
        value={step.people}
        onChange={(people) => {
          set({ people });
        }}
      />
      <div className="row">
        <label className="check">
          <input
            type="checkbox"
            checked={step.due !== null}
            onChange={(e) => {
              set({ due: e.target.checked ? { day: 0, time: '18:00' } : null });
            }}
          />
          <span>Has a deadline</span>
        </label>
        {step.due && (
          <>
            <select
              aria-label="Day"
              value={step.due.day}
              onChange={(e) => {
                set({ due: { day: Number(e.target.value), time: step.due?.time ?? '18:00' } });
              }}
            >
              {Array.from({ length: 8 }, (_, d) => (
                <option key={d} value={d}>
                  {d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : `In ${d} days`}
                </option>
              ))}
            </select>
            <TimeInput
              label="by"
              value={step.due.time}
              onChange={(time) => {
                set({ due: { day: step.due?.day ?? 0, time } });
              }}
            />
          </>
        )}
      </div>
      {error && <Alert>{error}</Alert>}
      <div className="sheet-foot">
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || !step.title.trim() || step.people.length === 0}
          onClick={() => {
            run(() => actions.addTask(step), onDone);
          }}
        >
          {step.people[0] === view.me ? 'Add to my tasks' : 'Ask them now'}
        </button>
      </div>
    </div>
  );
}

function SpaceSettings({ view, actions }: { view: SpaceView; actions: Actions }) {
  const { busy, error, run } = useAction();
  const [name, setName] = useState(view.name);
  const [sure, setSure] = useState<'live' | 'delete' | null>(null);
  const waiting = view.members.filter((m) => !m.isOwner && (m.joinedVia === 'practice' || m.status === 'invited') && m.phoneEnd);
  const open = view.tasks.filter((t) => t.status !== 'done').length;

  return (
    <div className="sheet-body settings">
      <div className="setting-name">
        <Field label="Name of this space" value={name} onChange={setName} />
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy || !name.trim() || name.trim() === view.name}
          onClick={() => {
            run(() => actions.change({ name }));
          }}
        >
          Save
        </button>
      </div>

      <div className="setting">
        <div>
          <strong>Autonomous mode</strong>
          <p>
            On: Huddle asks people as soon as you write what you need, and looks for someone else with the right skill when everyone says no. Off: you
            approve every plan first.
          </p>
        </div>
        <Toggle
          on={view.autopilot}
          label="Autonomous mode"
          onChange={(autopilot) => {
            run(() => actions.change({ autopilot }));
          }}
        />
      </div>

      {!view.live && (
        <div className="setting">
          <div>
            <strong>People answer by themselves</strong>
            <p>For testing: new tasks get an answer after a few seconds, and some people say no. Off: you answer for everyone.</p>
          </div>
          <Toggle
            on={view.autoplay}
            label="People answer by themselves"
            onChange={(autoplay) => {
              run(() => actions.change({ autoplay }));
            }}
          />
        </div>
      )}

      {!view.demo && (
        <div className="setting tall">
          <div>
            <strong>{view.live ? 'This space is live' : 'Reach real people'}</strong>
            <p>
              {view.live
                ? 'Texts and calls go to real phones. Going back to practice stops them and drops open tasks.'
                : 'Huddle starts sending real texts and calls through Twilio. Answers you gave for people in practice don’t count, so everyone is asked to join.'}
            </p>
          </div>
          {sure === 'live' ? (
            <div className="sure">
              <p>
                {view.live
                  ? `Stop all texts and calls${open > 0 ? `, and drop ${open} open ${open === 1 ? 'task' : 'tasks'}` : ''}?`
                  : `Send ${waiting.length} real ${waiting.length === 1 ? 'invitation' : 'invitations'} now${waiting.length > 0 ? ` to ${waiting.map((m) => m.name).join(', ')}` : ''}?${open > 0 ? ` ${open} practice ${open === 1 ? 'task is' : 'tasks are'} dropped.` : ''}`}
              </p>
              <button
                type="button"
                className="btn btn-primary btn-small"
                disabled={busy}
                onClick={() => {
                  run(
                    () => actions.change({ live: !view.live }),
                    () => {
                      setSure(null);
                    },
                  );
                }}
              >
                {view.live ? 'Yes, go back to practice' : 'Yes, go live'}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-small"
                onClick={() => {
                  setSure(null);
                }}
              >
                Not now
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-ghost btn-small"
              onClick={() => {
                setSure('live');
              }}
            >
              {view.live ? 'Back to practice' : 'Go live'}
            </button>
          )}
        </div>
      )}

      {error && <Alert>{error}</Alert>}
      <div className="sheet-foot">
        <button
          type="button"
          className="btn btn-danger-ghost"
          disabled={busy}
          onClick={() => {
            if (sure === 'delete') {
              run(actions.remove, () => {
                go({ page: 'spaces' });
              });
            } else setSure('delete');
          }}
        >
          {sure === 'delete' ? 'Yes, delete it for everyone' : 'Delete this space'}
        </button>
      </div>
    </div>
  );
}

/** What Huddle is doing, from who it is talking with, and the last thing it said. */
function huddleOf(view: SpaceView, states: Map<string, PersonState>, status: string | null, focus: string | null, now: Date): HuddleState {
  const name = (id: string) => (id === view.me ? 'you' : (view.members.find((m) => m.id === id)?.name ?? 'someone'));
  const onCall = view.members.filter((m) => states.get(m.id)?.kind === 'on-call').map((m) => name(m.id));
  const ringing = view.members.filter((m) => states.get(m.id)?.kind === 'ringing').map((m) => name(m.id));
  const line = onCall.length > 0 ? `Talking with ${onCall.join(' and ')}` : ringing.length > 0 ? `Calling ${ringing.join(' and ')}…` : status ? 'Keeping track' : 'Listening';
  const said = [...view.messages].reverse().find((m) => m.from === 'huddle' && m.memberId === focus && m.channel === 'call');
  const fresh = said && now.getTime() - Date.parse(said.at) < 25_000;
  return { line, quote: fresh ? shorten(said.text) : null, talking: onCall.length > 0 };
}

const shorten = (text: string): string => (text.length > 120 ? `${text.slice(0, 119).trimEnd()}…` : text);
