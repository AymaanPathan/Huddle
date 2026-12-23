import { Phone } from 'lucide-react';
import { useRef } from 'react';
import { timeAgo, useNow } from '../lib/time';
import type { Actions, SpaceView } from './data';
import { Detail, RequestRow } from './Live';
import type { PersonState, Situation } from './situation';
import { TaskCard } from './Tasks';

// Every request anyone made, by phone or by text. Nobody types one in here: you call Huddle, and
// what you asked for shows up on this page with who was asked, what they said and how it ended.

interface Props {
  view: SpaceView;
  actions: Actions;
  list: Situation[];
  shown: Situation | null;
  onShow: (id: string) => void;
  states: Map<string, PersonState>;
  focus: string | null;
  onFocus: (id: string) => void;
  onProfile: (id: string) => void;
  onPerson: (id: string) => void;
}

export function Requests({ view, actions, list, shown, onShow, states, focus, onFocus, onProfile, onPerson }: Props) {
  const steps = useRef<HTMLElement>(null);
  const needs = list.filter((s) => s.open && (s.draft || s.stuck));
  const moving = list.filter((s) => s.open && !s.draft && !s.stuck);
  const over = list.filter((s) => !s.open);
  const groups: [string, Situation[]][] = [
    ['Needs you', needs],
    ['Happening now', moving],
    ['Sorted', over],
  ];
  const selected = shown ?? list[0] ?? null;

  return (
    <div className="requests">
      <section className="requests-list" aria-label="Requests">
        <header className="page-head">
          <h1>Requests</h1>
          <p>Everything someone asked Huddle for, by phone or by text.</p>
        </header>
        <HowToAsk view={view} />
        {groups.map(
          ([title, items]) =>
            items.length > 0 && (
              <div key={title} className={`requests-group ${title === 'Needs you' ? 'strong' : ''}`}>
                <h2>
                  {title} <span>{items.length}</span>
                </h2>
                {items.map((s) => (
                  <RequestRow
                    key={s.id}
                    view={view}
                    s={s}
                    on={s.id === selected?.id}
                    onClick={() => {
                      onShow(s.id);
                    }}
                  />
                ))}
              </div>
            ),
        )}
        {list.length === 0 && <p className="requests-none">No requests yet. The first call to Huddle shows up here.</p>}
        <History view={view} />
      </section>

      <section className="requests-detail live" aria-label="The request">
        {selected ? (
          <>
            <Detail
              view={view}
              actions={actions}
              s={selected}
              states={states}
              focus={focus}
              onFocus={onFocus}
              onProfile={onProfile}
              onTasks={() => {
                steps.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
            />
            <section ref={steps} className="requests-steps">
              <h3>{selected.tasks.length === 1 ? 'The task' : `The ${String(selected.tasks.length)} tasks`}</h3>
              {selected.tasks.map((task) => (
                <TaskCard key={task.id} task={task} view={view} actions={actions} onPerson={onPerson} />
              ))}
            </section>
          </>
        ) : (
          <div className="live-head quiet">
            <h2>Nothing to show yet</h2>
            <p className="live-status">Pick a request on the left, or call Huddle to make one.</p>
          </div>
        )}
      </section>
    </div>
  );
}

/** Requests come in by phone. This says how. */
function HowToAsk({ view }: { view: SpaceView }) {
  const canCall = view.live && !view.demo && view.number;
  return (
    <div className="how-to-ask">
      <span className="call-icon">
        <Phone size={16} />
      </span>
      <div>
        <strong>{canCall ? <>To ask for something, call <a href={`tel:${view.number}`}>{view.number}</a></> : 'To ask for something, call Huddle'}</strong>
        <p>
          {view.demo
            ? 'In the demo, people answer by themselves. In your own space, you call and say what you need, in your own words.'
            : canCall
              ? 'Say what you need, by when, and who could help. Huddle reads the plan back, and starts when you say yes. Texting works too.'
              : 'Go live in Settings first, so Huddle can take calls and reach real phones.'}
        </p>
      </div>
    </div>
  );
}

function History({ view }: { view: SpaceView }) {
  const now = useNow();
  if (view.events.length === 0) return null;
  return (
    <details className="history">
      <summary>Everything that happened</summary>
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
