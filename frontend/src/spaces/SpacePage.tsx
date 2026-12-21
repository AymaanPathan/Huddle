import { ArrowUp, Boxes, ChevronsUpDown, ListPlus, LogOut, Phone, Plus, Settings, Users, Workflow, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { lazy, Suspense, useMemo, useState } from 'react';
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

// 3D is big, so it comes after the tasks are already on the screen.
const World = lazy(() => import('./World'));

const TABS: [SpaceTab, string, LucideIcon][] = [
  ['world', 'World', Boxes],
  ['people', 'People', Users],
  ['workflows', 'Workflows', Workflow],
];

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
  const counts: Record<SpaceTab, number> = { world: plans.length + mine.length, people: view.members.length, workflows: view.workflows.length };
  const add =
    view.isOwner && !view.demo
      ? () => {
          setAdding(true);
        }
      : null;

  return (
    <div className="shell">
      <aside className="sidebar">
        <a className="brand" href={href({ page: 'spaces' })} title="All spaces">
          <span className="brand-mark" aria-hidden="true" />
          <span>huddle</span>
        </a>
        <a className="space-switch" href={href({ page: 'spaces' })} title="Switch to another space">
          <span>
            <strong>{view.name}</strong>
            <small className={view.live ? 'live' : ''}>{view.live ? 'Live' : view.demo ? 'Demo, nothing is sent' : 'Practice, nothing is sent'}</small>
          </span>
          <ChevronsUpDown size={14} />
        </a>
        <nav aria-label="Parts of this space">
          {TABS.map(([key, label, Icon]) => (
            <a key={key} href={href({ page: 'space', id, tab: key })} className={tab === key ? 'on' : ''} aria-current={tab === key ? 'page' : undefined}>
              <Icon size={16} /> {label}
              {counts[key] > 0 && (
                <b className={key === 'world' ? 'hot' : ''} title={key === 'world' ? 'Waiting for you' : undefined}>
                  {counts[key]}
                </b>
              )}
            </a>
          ))}
        </nav>
        <div className="sidebar-foot">
          {!connected && <p className="offline">Reconnecting…</p>}
          {view.isOwner && (
            <button
              type="button"
              className="side-link"
              onClick={() => {
                setSettings(true);
              }}
            >
              <Settings size={16} /> <span>Settings</span>
            </button>
          )}
          {me.guest ? (
            <button type="button" className="btn btn-ghost side-account" onClick={onLogOut}>
              Create an account
            </button>
          ) : (
            <div className="side-me">
              <Avatar name={me.name} size={26} />
              <span title={me.email}>{me.name}</span>
              <button type="button" className="icon-button small quiet" aria-label="Log out" title="Log out" onClick={onLogOut}>
                <LogOut size={15} />
              </button>
            </div>
          )}
        </div>
      </aside>

      <main className={`space-main on-${tab}`}>
        {tab === 'world' && (
          <div className="space-world">
            <div className="world-stage">
              <Suspense fallback={<Loading label="Building the world" />}>
                <World view={view} chosen={person} onPerson={setPerson} onAdd={add} />
              </Suspense>
              {!onlyMe && <Numbers view={view} />}
              <ul className="legend">
                <li className="finished">Finished task</li>
                <li className="doing">Said yes</li>
                <li className="asking">Waiting for an answer</li>
                <li className="late">Late</li>
              </ul>
            </div>
            <section className="space-side" aria-label="Tasks">
              <div className="space-scroll">
                {onlyMe ? (
                  <div className="first-steps">
                    <h2>Your world is ready. Now add people.</h2>
                    <p>Everyone you add gets a plot and an invitation. When they join, their building goes up, and it grows with every task they finish.</p>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => {
                        setAdding(true);
                      }}
                    >
                      <Plus size={15} /> Add your first person
                    </button>
                  </div>
                ) : (
                  <Tasks view={view} actions={actions} onPerson={setPerson} />
                )}
                <History view={view} />
              </div>
              <AskBar
                view={view}
                actions={actions}
                onCall={() => {
                  setCalling(true);
                }}
                onWorkflow={(next) => {
                  setDrafts((d) => ({ ...d, new: next }));
                  go({ page: 'space', id, tab: 'workflows' });
                }}
              />
            </section>
          </div>
        )}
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
      </main>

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
        id={person}
        onClose={() => {
          setPerson(null);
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

/** The state of everything, readable in one look. */
function Numbers({ view }: { view: SpaceView }) {
  const { drafts, mine, moving, later } = sortTasks(view);
  const asking = moving.filter((t) => t.status === 'asking').length;
  const numbers: [number, string, string][] = [
    [drafts.length + mine.length, drafts.length + mine.length === 1 ? 'needs you' : 'need you', 'needs'],
    [asking, 'waiting for an answer', 'asking'],
    [moving.length - asking, 'under way', 'doing'],
    [later.length, 'up next', ''],
    [view.members.reduce((sum, m) => sum + m.helped, 0), 'done in 30 days', ''],
  ];
  return (
    <dl className="numbers">
      {numbers.map(([count, label, tone]) => (
        <div key={label} className={count > 0 ? tone : ''}>
          <dt>{label}</dt>
          <dd>{count}</dd>
        </div>
      ))}
    </dl>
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
      <textarea
        rows={2}
        value={text}
        disabled={busy}
        aria-label="What needs to happen?"
        placeholder={`What needs to happen? For example: ${EXAMPLES[view.tasks.length % 2] ?? ''}`}
        onChange={(e) => {
          setText(e.target.value);
          setError(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) submit(e);
        }}
      />
      <div className="ask-row">
        {view.isOwner && (
          <label className="auto" title="Huddle starts right away, and looks for someone else when people say no">
            <Toggle
              on={view.autopilot}
              label="Autonomous mode"
              onChange={(on) => {
                run(() => actions.change({ autopilot: on }));
              }}
            />
            <span>
              Autonomous
              <small>{view.autopilot ? 'Asks right away' : 'Asks you first'}</small>
            </span>
          </label>
        )}
        <button
          type="button"
          className="icon-button small push-right"
          aria-label="Add a task by hand"
          title="Add a task by hand"
          onClick={() => {
            setByHand(true);
          }}
        >
          <ListPlus size={15} />
        </button>
        <button type="button" className="btn btn-ghost btn-small" title="Say it instead of typing" onClick={onCall}>
          <Phone size={14} /> Call
        </button>
        <button type="submit" className="btn btn-primary btn-small" disabled={busy || !text.trim()}>
          {busy ? 'Planning…' : 'Ask'} <ArrowUp size={14} />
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
