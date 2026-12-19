import { ListPlus, Settings, Sparkles, X } from 'lucide-react';
import { lazy, Suspense, useMemo, useState } from 'react';
import type { SyntheticEvent } from 'react';
import { go, href } from '../lib/route';
import type { SpaceTab } from '../lib/route';
import { timeAgo, useNow } from '../lib/time';
import { Loading, Sheet, Toggle } from '../ui/bits';
import { Alert, Field } from '../ui/fields';
import { actionsFor, planFrom, useSpace } from './data';
import type { Actions, PlanStep, SpaceView } from './data';
import { PeoplePicker, TimeInput, useAction } from './parts';
import { People, PersonSheet } from './People';
import { Tasks } from './Tasks';
import { Workflows } from './Workflows';
import type { Editing } from './Workflows';
import './spaces.css';

// 3D is big, so it comes after the tasks are already on the screen.
const World = lazy(() => import('./World'));

const TABS: [SpaceTab, string][] = [
  ['world', 'World'],
  ['people', 'People'],
  ['workflows', 'Workflows'],
];

export function SpacePage({ id, tab }: { id: string; tab: SpaceTab }) {
  const { view, connected, gone } = useSpace(id);
  const actions = useMemo(() => actionsFor(id), [id]);
  const [person, setPerson] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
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

  const openTab = (next: SpaceTab) => {
    go({ page: 'space', id, tab: next });
  };
  const onlyMe = view.members.length < 2;

  return (
    <div className="space">
      <div className="space-bar">
        <h1>{view.name}</h1>
        <nav className="segmented" aria-label="Parts of this space">
          {TABS.map(([key, label]) => (
            <a key={key} href={href({ page: 'space', id, tab: key })} className={tab === key ? 'on' : ''} aria-current={tab === key ? 'page' : undefined}>
              {label}
            </a>
          ))}
        </nav>
        <span className={view.live ? 'mode live' : 'mode'} title={view.live ? 'Texts and calls are real' : 'Nothing is sent to anyone'}>
          {view.live ? 'Live' : view.demo ? 'Demo' : 'Practice'}
        </span>
        {!connected && <span className="mode offline">Reconnecting…</span>}
        {view.isOwner && (
          <button
            type="button"
            className="icon-button"
            aria-label="Settings of this space"
            onClick={() => {
              setSettings(true);
            }}
          >
            <Settings size={16} />
          </button>
        )}
      </div>

      {tab === 'world' && (
        <div className="space-world">
          <div className="world-stage">
            <Suspense fallback={<Loading label="Building the world" />}>
              <World view={view} chosen={person} onPerson={setPerson} />
            </Suspense>
            <ul className="legend">
              <li className="lit">Lit: can be asked now</li>
              <li className="asking">Waiting for an answer</li>
              <li className="doing">Said yes</li>
              <li className="late">Late</li>
            </ul>
          </div>
          <aside className="space-side">
            <div className="space-scroll">
              {onlyMe ? (
                <div className="tasks-empty">
                  <strong>It’s just you here</strong>
                  <p>Add the people you usually ask for help: family, friends, a neighbour. Each one gets an invitation.</p>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      setAdding(true);
                      openTab('people');
                    }}
                  >
                    Add your first person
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
              onWorkflow={(next) => {
                setEditing(next);
                openTab('workflows');
              }}
            />
          </aside>
          <PersonSheet
            view={view}
            actions={actions}
            id={person}
            onClose={() => {
              setPerson(null);
            }}
          />
        </div>
      )}
      {tab === 'people' && <People view={view} actions={actions} adding={adding} onAdding={setAdding} />}
      {tab === 'workflows' && <Workflows view={view} actions={actions} editing={editing} onEdit={setEditing} />}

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

function AskBar({ view, actions, onWorkflow }: { view: SpaceView; actions: Actions; onWorkflow: (editing: Editing) => void }) {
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
          className="btn btn-ghost btn-small push-right"
          onClick={() => {
            setByHand(true);
          }}
        >
          <ListPlus size={15} /> By hand
        </button>
        <button type="submit" className="btn btn-primary btn-small" disabled={busy || !text.trim()}>
          <Sparkles size={15} /> {busy ? 'Planning…' : 'Ask Huddle'}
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
