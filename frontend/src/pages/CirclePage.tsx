import { AnimatePresence, motion } from 'motion/react';
import { Check, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { lazy, Suspense, useMemo, useState } from 'react';
import type { SyntheticEvent } from 'react';
import { api, messageOf } from '../lib/api';
import { LIVE_STATUS } from '../lib/labels';
import { useData } from '../lib/live';
import { go, href, STEPS } from '../lib/route';
import type { Route, Step } from '../lib/route';
import type { CircleDetail } from '../lib/types';
import { Loading, Pulse } from '../ui/bits';
import { FocusContext } from '../world/focus';
import type { Focus } from '../world/focus';
import { Alert } from '../ui/fields';
import { Activity } from './Activity';
import { Info } from './Info';
import { People } from './People';
import { Workflows } from './Workflows';

// The 3D world is big, so it loads only when a circle is opened.
const World = lazy(() => import('../world/World').then((m) => ({ default: m.World })));

const STEP_TEXT: Record<Step, { title: string; text: string }> = {
  info: { title: 'Info', text: 'Who this circle is for' },
  people: { title: 'People', text: 'Who helps, and their job' },
  workflows: { title: 'Workflows', text: 'What Huddle should do' },
  activity: { title: 'Activity', text: 'What happened' },
};

export function CirclePage({ route }: { route: Extract<Route, { page: 'circle' }> }) {
  const { data: circle, error, reload } = useData(() => api.circle(route.id), `circle:${route.id}`, route.id);
  const { data: activity } = useData(() => api.activity(route.id), `world:${route.id}`, route.id);
  const [focus, setFocus] = useState<Focus>(null);
  // Clicking a house opens that person. The number makes the people page open them again on a second click.
  const [picked, setPicked] = useState<{ id: string; n: number } | null>(null);
  const openRuns = useMemo(() => (activity?.runs ?? []).filter((r) => r.status === 'waiting' || r.status === 'taken'), [activity]);

  if (!circle) return error ? <Alert>{error}</Alert> : <Loading />;

  const done: Record<Step, boolean> = { ...circle.setup, activity: false };
  const locked: Record<Step, string | null> = {
    info: null,
    people: circle.setup.info ? null : 'Finish step 1 first',
    workflows: circle.people.length > 0 ? null : 'Add people first',
    activity: null,
  };
  const step = locked[route.step] ? 'info' : route.step;

  const pick = (who: string) => {
    if (who === 'parent') {
      go({ page: 'circle', id: circle.id, step: 'info', workflow: null });
      return;
    }
    setPicked((p) => ({ id: who, n: (p?.n ?? 0) + 1 }));
    go({ page: 'circle', id: circle.id, step: 'people', workflow: null });
  };

  return (
    <FocusContext.Provider value={setFocus}>
      <div className="circle-layout">
        <section className="stage" aria-label={`${circle.name}, as a small world`}>
          <Suspense fallback={<Loading label="Building the world" />}>
            <World circle={circle} runs={openRuns} focus={focus} onPick={pick} />
          </Suspense>
          <AnimatePresence>
            {circle.live && (
              <motion.a
                className="live-banner"
                href={href({ page: 'circle', id: circle.id, step: 'activity', workflow: null })}
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
              >
                <Pulse tone="red" />
                <strong>Live now</strong>
                <span>{circle.live.summary}</span>
                <span className="live-banner-state">{LIVE_STATUS[circle.live.status]}</span>
              </motion.a>
            )}
          </AnimatePresence>
        </section>

        <aside className="panel">
          <CircleHeader circle={circle} />

          <nav className="stepper" aria-label="Steps">
            {STEPS.map((s, i) => {
              const isLocked = locked[s];
              const className = ['step', s === step && 'active', done[s] && 'done', isLocked && 'locked'].filter(Boolean).join(' ');
              return (
                <a
                  key={s}
                  className={className}
                  href={isLocked ? undefined : href({ page: 'circle', id: circle.id, step: s, workflow: null })}
                  aria-current={s === step ? 'step' : undefined}
                  aria-disabled={isLocked ? true : undefined}
                  title={isLocked ?? STEP_TEXT[s].text}
                  onClick={() => {
                    setFocus(null);
                  }}
                >
                  <span className="step-num">{done[s] ? <Check size={12} strokeWidth={3} /> : String(i + 1)}</span>
                  <strong>{STEP_TEXT[s].title}</strong>
                  {s === step && <motion.span layoutId="step-glow" className="step-glow" />}
                </a>
              );
            })}
          </nav>

          <motion.div key={step} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
            {step === 'info' && <Info circle={circle} onSaved={reload} />}
            {step === 'people' && <People key={picked?.n ?? 0} circle={circle} open={picked?.id ?? null} />}
            {step === 'workflows' && <Workflows circle={circle} />}
            {step === 'activity' && <Activity circle={circle} workflow={route.workflow} />}
          </motion.div>
        </aside>
      </div>
    </FocusContext.Provider>
  );
}

function CircleHeader({ circle }: { circle: CircleDetail }) {
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(circle.name);
  const [error, setError] = useState<string | null>(null);

  const rename = (e: SyntheticEvent) => {
    e.preventDefault();
    api
      .renameCircle(circle.id, name)
      .then(() => {
        setRenaming(false);
        setError(null);
      })
      .catch((err: unknown) => {
        setError(messageOf(err));
      });
  };

  const remove = () => {
    setMenu(false);
    if (!confirm(`Delete “${circle.name}”? Its people, workflows and activity are deleted too. This can't be undone.`)) return;
    api
      .deleteCircle(circle.id)
      .then(() => {
        go({ page: 'circles' });
      })
      .catch((err: unknown) => {
        setError(messageOf(err));
      });
  };

  return (
    <header className="circle-head">
      <div>
        <p className="eyebrow">{circle.parent.name ? `Looking after ${circle.parent.address}` : 'New circle'}</p>
        {renaming ? (
          <form className="rename" onSubmit={rename}>
            <input
              value={name}
              aria-label="Circle name"
              onChange={(e) => {
                setName(e.target.value);
              }}
            />
            <button type="submit" className="btn btn-primary btn-small">
              Save
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-small"
              onClick={() => {
                setRenaming(false);
                setName(circle.name);
              }}
            >
              Cancel
            </button>
          </form>
        ) : (
          <h1>{circle.name}</h1>
        )}
        {error && <Alert>{error}</Alert>}
      </div>
      <div className="menu-wrap">
        <button
          type="button"
          className="icon-button"
          aria-label="Circle options"
          aria-expanded={menu}
          onClick={() => {
            setMenu(!menu);
          }}
        >
          <MoreHorizontal size={18} />
        </button>
        <AnimatePresence>
          {menu && (
            <motion.div className="menu" initial={{ opacity: 0, y: -4, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -4 }}>
              <button
                type="button"
                onClick={() => {
                  setMenu(false);
                  setRenaming(true);
                }}
              >
                <Pencil size={15} /> Rename
              </button>
              <button type="button" className="danger" onClick={remove}>
                <Trash2 size={15} /> Delete circle
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </header>
  );
}
