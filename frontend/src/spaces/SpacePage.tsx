import { ChevronsUpDown, LogOut, Phone, PhoneCall, Settings } from 'lucide-react';
import { lazy, Suspense, useMemo, useState } from 'react';
import { Live } from './Live';
import { focusOf, situations, stateOf } from './situation';
import type { PersonState } from './situation';
import { HUDDLE } from './huddle';
import type { HuddleState } from './huddle';
import type { Me } from '../lib/api';
import { go, href } from '../lib/route';
import type { SpaceTab } from '../lib/route';
import { useNow } from '../lib/time';
import { Loading, Sheet, Toggle } from '../ui/bits';
import { Alert, Field } from '../ui/fields';
import { actionsFor, sortTasks, useSpace } from './data';
import type { Actions, SpaceView } from './data';
import { useAction } from './parts';
import { AddPerson, People, PersonSheet } from './People';
import { Requests } from './Requests';
import { Workflows } from './Workflows';
import type { Drafts } from './Workflows';
import './spaces.css';
import './hud.css';
import './shell.css';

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
  // Clicking Huddle points at the number to call.
  const [nudge, setNudge] = useState(0);
  const [drafts, setDrafts] = useState<Drafts>({});
  const [settings, setSettings] = useState(false);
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

  const { drafts: plans, mine } = sortTasks(view);
  const waiting = plans.length + mine.length;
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
  const speaking = speakersOf(view, states, now);
  const huddle = huddleOf(view, states, shown?.status ?? null, focus, speaking, now);
  const open = list.filter((x) => x.open).length;
  const show = (next: string) => {
    setShownId(next);
    setFocusId(null);
  };
  const tabs: { tab: SpaceTab; label: string; count?: number; hot?: boolean }[] = [
    { tab: 'world', label: 'Town' },
    { tab: 'requests', label: 'Requests', count: waiting || open || undefined, hot: waiting > 0 },
    { tab: 'workflows', label: 'Workflows', count: view.workflows.length || undefined },
    { tab: 'people', label: 'People', count: view.members.length },
  ];

  return (
    <div className={`hud shell on-${tab}`}>
      <header className="shell-top">
        <a className="shell-space" href={href({ page: 'spaces' })} title="Your other spaces">
          <span className="hud-mark" aria-hidden="true" />
          <span>
            <strong>
              {view.name} <ChevronsUpDown size={13} />
            </strong>
            <small>
              <i className={view.live ? 'live' : ''} />
              {view.live ? 'Live' : view.demo ? 'Demo' : 'Practice'} · {view.members.length} {view.members.length === 1 ? 'person' : 'people'}
              {!connected && ' · reconnecting…'}
            </small>
          </span>
        </a>

        <nav className="shell-tabs" aria-label="Parts of this space">
          {tabs.map((t) => (
            <a key={t.tab} href={href({ page: 'space', id, tab: t.tab })} className={tab === t.tab ? 'on' : ''} aria-current={tab === t.tab ? 'page' : undefined}>
              {t.label}
              {t.count !== undefined && <b className={t.hot ? 'hot' : ''}>{t.count}</b>}
            </a>
          ))}
        </nav>

        <div className="shell-end">
          <CallPill view={view} states={states} nudge={nudge} />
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
        </div>
      </header>

      <main className="shell-main">
        {tab === 'world' && (
          <>
            <Suspense fallback={<div className="street-stage street-wait" />}>
              <Stage
                view={view}
                states={states}
                huddle={huddle}
                speaking={speaking}
                focus={focus}
                from={shown?.from ?? null}
                chosen={focusId}
                onPerson={(next) => {
                  setFocusId(next);
                }}
                onHuddle={() => {
                  setNudge((n) => n + 1);
                }}
              />
            </Suspense>
            <Live
              view={view}
              actions={actions}
              list={list}
              shown={shown}
              onShow={show}
              states={states}
              focus={focus}
              onFocus={setFocusId}
              onProfile={setProfile}
              onAdd={add}
              onTasks={() => {
                if (shown) go({ page: 'space', id, tab: 'requests' });
              }}
            />
          </>
        )}
        {tab === 'requests' && (
          <Requests
            view={view}
            actions={actions}
            list={list}
            shown={shown}
            onShow={show}
            states={states}
            focus={focus}
            onFocus={setFocusId}
            onProfile={setProfile}
            onPerson={setPerson}
          />
        )}
        {tab === 'workflows' && (
          <div className="shell-page full">
            <Workflows
              view={view}
              actions={actions}
              drafts={drafts}
              onDraft={(key, draft) => {
                setDrafts((d) => ({ ...d, [key]: draft ?? undefined }));
              }}
            />
          </div>
        )}
        {tab === 'people' && (
          <div className="shell-page">
            <People view={view} onPerson={setPerson} onAdd={add} />
          </div>
        )}
      </main>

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

/** E.164 to how people write it: +1 (555) 010-2030, or spaced groups elsewhere. */
function spoken(number: string): string {
  const us = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(number);
  if (us) return `+1 (${us[1] ?? ''}) ${us[2] ?? ''}-${us[3] ?? ''}`;
  return number.replace(/^(\+\d{1,3})(\d{3,4})(\d{3})(\d+)$/, '$1 $2 $3 $4');
}

/**
 * Huddle is a phone number, so nobody types here: you call, say what you need, and watch the town
 * do it. This says which number to call, and turns live while you are on the phone.
 */
function CallPill({ view, states, nudge }: { view: SpaceView; states: Map<string, PersonState>; nudge: number }) {
  if (states.get(view.me)?.kind === 'on-call') {
    return (
      <span className="call-pill live-call" role="status">
        <PhoneCall size={15} />
        On the phone with Huddle
      </span>
    );
  }
  const number = view.number ? spoken(view.number) : null;
  // A new key replays the flash each time Huddle is clicked in the town.
  const key = String(nudge);
  const flash = nudge > 0 ? 'flash' : '';
  if (view.live && !view.demo && number) {
    return (
      <a key={key} className={`call-pill ${flash}`} href={`tel:${view.number}`} title="Call Huddle and say what you need">
        <Phone size={15} />
        Call Huddle <b>{number}</b>
      </a>
    );
  }
  return (
    <span key={key} className={`call-pill quiet ${flash}`} title={view.demo ? 'Make your own space to call Huddle for real' : 'Go live in Settings to take calls'}>
      <Phone size={15} />
      {view.demo ? 'Demo · people answer by themselves' : 'Practice · go live to take calls'}
    </span>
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

/** About how long Huddle takes to say a line out loud. */
const speechMs = (text: string): number => Math.min(14_000, Math.max(1500, text.length * 65));

/**
 * Who is speaking on a call right now, from the words as they arrive: Huddle while its last line
 * is being said, otherwise the person on the phone with it, just after they said something.
 */
function speakersOf(view: SpaceView, states: Map<string, PersonState>, now: Date): Set<string> {
  const speaking = new Set<string>();
  for (const member of view.members) {
    if (states.get(member.id)?.kind !== 'on-call') continue;
    const last = view.messages.findLast((m) => m.memberId === member.id && m.channel === 'call');
    if (!last) continue;
    const ago = now.getTime() - Date.parse(last.at);
    if (last.from === 'huddle' && ago < speechMs(last.text)) speaking.add(HUDDLE);
    if (last.from === 'member' && ago < 3000) speaking.add(member.id);
  }
  return speaking;
}

/** What Huddle is doing, from who it is talking with, and the last thing it said. */
function huddleOf(view: SpaceView, states: Map<string, PersonState>, status: string | null, focus: string | null, speaking: Set<string>, now: Date): HuddleState {
  const name = (id: string) => (id === view.me ? 'you' : (view.members.find((m) => m.id === id)?.name ?? 'someone'));
  const onCall = view.members.filter((m) => states.get(m.id)?.kind === 'on-call').map((m) => name(m.id));
  const ringing = view.members.filter((m) => states.get(m.id)?.kind === 'ringing').map((m) => name(m.id));
  const line = onCall.length > 0 ? `On the phone with ${onCall.join(' and ')}` : ringing.length > 0 ? `Calling ${ringing.join(' and ')}…` : status ? 'Keeping track' : 'Waiting for a call';
  const said = view.messages.findLast((m) => m.from === 'huddle' && m.memberId === focus && m.channel === 'call');
  const fresh = said && now.getTime() - Date.parse(said.at) < 25_000;
  return { line, quote: fresh ? shorten(said.text) : null, talking: speaking.has(HUDDLE), onCall: onCall.length > 0 || ringing.length > 0 };
}

const shorten = (text: string): string => (text.length > 120 ? `${text.slice(0, 119).trimEnd()}…` : text);
