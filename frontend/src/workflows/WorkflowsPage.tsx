import { useState } from 'react';
import { nameOf } from '../lib/people';
import { readableTime, timeAgo, useNow } from '../lib/time';
import type { CarePlan, DashboardContact, Overview } from '../lib/types';
import { Canvas } from './Canvas';
import { Composer } from './Composer';
import { isNeed, isTimed, workflowsOf } from './describe';
import type { Workflow } from './describe';
import { drawWorkflow } from './graph';
import type { PlanDraft } from './usePlanDraft';

interface Props {
  overview: Overview;
  draft: PlanDraft;
  me: DashboardContact | null;
  onChooseMe: (id: string) => void;
}

/** Write what should happen, see it drawn, and save it once it looks right. */
export function WorkflowsPage({ overview, draft, me, onChooseMe }: Props) {
  const now = useNow();
  const { current: saved, savedAt, author, timedRulesRun } = overview.plan;
  const { live } = overview;
  const plan = draft.plan ?? saved;
  const workflows = workflowsOf(plan, overview);
  const before = workflowsOf(saved, overview);

  const changeOf = (w: Workflow): 'New' | 'Changed' | null => {
    if (!draft.plan || w.builtIn) return null;
    const old = before.find((b) => b.key === w.key && !b.builtIn);
    if (!old) return 'New';
    return JSON.stringify(old.rule) === JSON.stringify(w.rule) ? null : 'Changed';
  };
  const removed = draft.plan
    ? before.filter((b) => !b.builtIn && !workflows.some((w) => w.key === b.key && !w.builtIn))
    : [];

  const [chosen, setChosen] = useState<string | null>(null);
  // After a change, show what changed until the person picks something else.
  const selected = workflows.find((w) => w.key === chosen) ?? workflows.find((w) => changeOf(w)) ?? workflows[0];

  // Updates arrive often. Only redraw when the drawing is really different.
  const drawing = JSON.stringify(selected ? drawWorkflow(selected, plan, overview) : { steps: [], links: [] });

  const isRunning = (w: Workflow): boolean =>
    live !== null && !draft.plan && w.kind === (live.kind === 'talk' ? 'wants_to_talk' : 'emergency');

  return (
    <div className="workflows-page">
      <section className="workflow-list" aria-label="All workflows">
        <h1>Workflows</h1>
        <p className="hint">
          {savedAt
            ? `Saved by ${author ?? 'the family'}, ${timeAgo(savedAt, now)}`
            : 'Nobody has written a plan yet. Huddle uses this one until you do.'}
        </p>
        <ul>
          {workflows.map((w) => {
            const change = changeOf(w);
            return (
              <li key={w.key}>
                <button
                  type="button"
                  aria-pressed={w === selected}
                  onClick={() => {
                    setChosen(w.key);
                  }}
                >
                  <strong>{w.title}</strong>
                  <span>{w.when}</span>
                  {isRunning(w) && <em className="badge badge-live">Running now</em>}
                  {change && <em className="badge badge-live">{change}</em>}
                  {!change && isTimed(w.kind) && !timedRulesRun && <em className="badge">Not running yet</em>}
                </button>
              </li>
            );
          })}
          {removed.map((w) => (
            <li key={`removed-${w.key}`} className="removed">
              <strong>{w.title}</strong>
              <span>Will be removed</span>
            </li>
          ))}
        </ul>
        <NightHours plan={plan} overview={overview} />
      </section>

      <section className="board" aria-label={selected?.title}>
        <div className="board-bar">
          {draft.plan ? (
            <>
              <p className="draft-note">
                <strong>Check before saving.</strong> Huddle follows the old plan until you save.
              </p>
              <button type="button" className="button" disabled={draft.isSaving} onClick={draft.discard}>
                Discard
              </button>
              <button
                type="button"
                className="button button-main"
                disabled={draft.isSaving || draft.isThinking || !me}
                onClick={() => {
                  setChosen(selected?.key ?? null);
                  void draft.save();
                }}
              >
                {draft.isSaving ? 'Saving…' : 'Save plan'}
              </button>
            </>
          ) : (
            <h2>{selected?.title}</h2>
          )}
          {selected?.rule && !selected.builtIn && (
            <button
              type="button"
              className="link"
              disabled={draft.isThinking || draft.isSaving}
              onClick={() => {
                if (selected.rule) draft.remove(selected.rule);
                setChosen(null);
              }}
            >
              Remove this workflow
            </button>
          )}
        </div>
        {selected && isTimed(selected.kind) && !timedRulesRun && (
          <p className="note note-warm board-note">You can plan this now, but Huddle can't make calls at set times yet.</p>
        )}
        {selected && isNeed(selected.kind) && (
          <p className="note note-warm board-note">For now Huddle texts the first person. Calling them one by one until someone says yes comes next.</p>
        )}
        <Canvas
          key={drawing}
          drawing={drawing}
          contacts={overview.contacts}
          live={selected && isRunning(selected) ? live : null}
        />
        <Composer
          overview={overview}
          me={me}
          onChooseMe={onChooseMe}
          draft={{
            ...draft,
            ask: (request) => {
              setChosen(null);
              return draft.ask(request);
            },
          }}
        />
      </section>
    </div>
  );
}

function NightHours({ plan, overview }: { plan: CarePlan; overview: Overview }) {
  if (plan.quietHours.length === 0) return null;
  return (
    <div className="night">
      <h2>Night hours</h2>
      <ul>
        {plan.quietHours.map((q) => (
          <li key={q.contact}>
            <strong>{nameOf(overview, q.contact)}</strong>
            <span>
              {readableTime(q.from)} – {readableTime(q.to)}, {q.emergencies === 'text_only' ? 'text only' : 'called last'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
