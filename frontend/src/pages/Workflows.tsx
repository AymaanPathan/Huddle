import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, ArrowUp, History, Pencil, Sparkles, Trash2, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { SyntheticEvent } from 'react';
import { api, messageOf } from '../lib/api';
import { useData } from '../lib/live';
import { go, href } from '../lib/route';
import { timeAgo, useNow } from '../lib/time';
import type { CarePlan, CircleDetail, DraftResponse, WorkflowView } from '../lib/types';
import { Loading, Toggle } from '../ui/bits';
import { useShowInWorld } from '../world/focus';
import type { Focus } from '../world/focus';
import { Alert } from '../ui/fields';

/** null: no composer open. `workflow` null: a new workflow. */
type Composing = { workflow: WorkflowView | null } | null;

export function Workflows({ circle }: { circle: CircleDetail }) {
  const { data, error, reload } = useData(() => api.workflows(circle.id), `workflows:${circle.id}`, circle.id);
  const [composing, setComposing] = useState<Composing>(null);

  if (!data) return error ? <Alert>{error}</Alert> : <Loading />;
  const showComposer = composing ?? (data.length === 0 ? { workflow: null } : null);

  return (
    <div className="stack">
      <div className="step-intro step-intro-row">
        <div>
          <h2>What should Huddle do?</h2>
          <p>Write it in plain English. Huddle turns it into steps it follows on real calls and texts. Make as many as you need.</p>
        </div>
        {!showComposer && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setComposing({ workflow: null });
            }}
          >
            <Sparkles size={16} /> New workflow
          </button>
        )}
      </div>

      <AnimatePresence mode="popLayout">
        {showComposer && (
          <Composer
            key={showComposer.workflow?.id ?? 'new'}
            circle={circle}
            workflow={showComposer.workflow}
            canCancel={data.length > 0}
            onClose={() => {
              setComposing(null);
              reload();
            }}
          />
        )}
      </AnimatePresence>

      {data.length > 0 && (
        <div className="workflow-list">
          {data.map((w, i) => (
            <WorkflowCard
              key={w.id}
              circle={circle}
              workflow={w}
              index={i}
              onEdit={() => {
                setComposing({ workflow: w });
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onChanged={reload}
            />
          ))}
        </div>
      )}


      {circle.setup.workflows && (
        <button
          type="button"
          className="next-card next-card-wide"
          onClick={() => {
            go({ page: 'circle', id: circle.id, step: 'activity', workflow: null });
          }}
        >
          <span>
            <small>Step 4</small>
            You're set. Watch what happens on the activity page
          </span>
          <ArrowRight size={18} />
        </button>
      )}
    </div>
  );
}

const ORDER = ['emergency', 'medical', 'medicine', 'ride', 'bill', 'doctor_visit', 'errand', 'lonely', 'wants_to_talk'];

/** The most important rule of a workflow, as a route on the map. */
function routeOf(plan: CarePlan, label: string): Focus {
  const rules = [...plan.rules].sort((a, b) => ORDER.indexOf(a.when.trigger) - ORDER.indexOf(b.when.trigger));
  const rule = rules.find((r) => r.do.ring.length > 0 || r.do.text.length > 0);
  if (!rule) return null;
  return { kind: 'route', label, steps: rule.do.ring.map((g) => g.contacts), text: rule.do.text };
}

function examples(circle: CircleDetail): string[] {
  const [a, b] = circle.people.map((p) => p.name);
  const who = circle.parent.address || 'Papa';
  const first = a ?? 'Priya';
  const second = b ?? first;
  return [
    `If ${who} falls or feels unwell, call ${second} first because they live close. If nobody answers, call everyone.`,
    `Every morning at 9, call ${who} to check in. If they don't pick up, try again after 10 minutes, then text ${first}.`,
    `When ${who} runs out of medicine, text ${second}. Never call ${first} at night, only text.`,
  ];
}

function Composer({ circle, workflow, canCancel, onClose }: { circle: CircleDetail; workflow: WorkflowView | null; canCancel: boolean; onClose: () => void }) {
  const [prompt, setPrompt] = useState('');
  const [draft, setDraft] = useState<DraftResponse | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState<'drafting' | 'saving' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const show = useShowInWorld();

  useEffect(() => {
    show(draft ? routeOf(draft.plan, draft.title) : null);
  }, [draft, show]);
  useEffect(() => () => {
    show(null);
  }, [show]);

  useEffect(() => {
    box.current?.focus();
    return () => abort.current?.abort();
  }, []);

  const build = (e?: SyntheticEvent) => {
    e?.preventDefault();
    if (!prompt.trim()) return;
    abort.current = new AbortController();
    setBusy('drafting');
    setError(null);
    api
      .draft(circle.id, prompt, workflow?.id ?? null, abort.current.signal)
      .then((result) => {
        setDraft(result);
        setName(result.title);
      })
      .catch((err: unknown) => {
        if (!abort.current?.signal.aborted) setError(messageOf(err));
      })
      .finally(() => {
        setBusy(null);
      });
  };

  const save = () => {
    if (!draft) return;
    setBusy('saving');
    setError(null);
    api
      .saveWorkflow(circle.id, { name, prompt, plan: draft.plan, workflowId: workflow?.id ?? null })
      .then(onClose)
      .catch((err: unknown) => {
        setError(messageOf(err));
        setBusy(null);
      });
  };

  return (
    <motion.section className="composer" layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>
      <div className="composer-glow" aria-hidden="true" />
      <header className="composer-head">
        <p className="eyebrow">
          <Sparkles size={13} /> {workflow ? `Change “${workflow.name}”` : 'New workflow'}
        </p>
        {canCancel && (
          <button type="button" className="btn btn-ghost btn-small" onClick={onClose}>
            Cancel
          </button>
        )}
      </header>

      {!draft ? (
        <form onSubmit={build}>
          <div className={busy ? 'prompt-box busy' : 'prompt-box'}>
            <textarea
              ref={box}
              value={prompt}
              rows={4}
              maxLength={2000}
              disabled={busy !== null}
              placeholder={workflow ? 'What should change? e.g. “Also call Rahul if nobody answers.”' : 'Describe what should happen, and who should do it…'}
              onChange={(e) => {
                setPrompt(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) build();
              }}
            />
            <button type="submit" className="send" aria-label="Build workflow" disabled={busy !== null || !prompt.trim()}>
              <ArrowUp size={18} />
            </button>
          </div>
          {busy === 'drafting' ? (
            <p className="thinking">
              <span className="shimmer">Huddle is turning this into steps…</span>
            </p>
          ) : (
            !workflow && (
              <div className="examples">
                <span>Try</span>
                {examples(circle).map((text) => (
                  <button
                    key={text}
                    type="button"
                    onClick={() => {
                      setPrompt(text);
                      box.current?.focus();
                    }}
                  >
                    {text}
                  </button>
                ))}
              </div>
            )
          )}
        </form>
      ) : (
        <div className="draft">
          <blockquote className="draft-prompt">“{prompt}”</blockquote>
          <label className="field">
            <span className="field-label">Name</span>
            <input
              value={name}
              onChange={(e) => {
                setName(e.target.value);
              }}
            />
          </label>

          <ol className="flow">
            {draft.lines.map((line, i) => (
              <motion.li key={line} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.08 * i }}>
                <span className="flow-num">{i + 1}</span>
                <span>{line}</span>
              </motion.li>
            ))}
          </ol>

          {draft.notSupported.length > 0 && (
            <div className="callout callout-warn">
              <TriangleAlert size={16} />
              <div>
                <strong>Huddle can’t do this part yet</strong>
                <ul>
                  {draft.notSupported.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
          {draft.problems.length > 0 && (
            <div className="callout callout-danger">
              <TriangleAlert size={16} />
              <div>
                <strong>Can’t save this yet</strong>
                <ul>
                  {draft.problems.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          <div className="row">
            <button type="button" className="btn btn-primary" disabled={busy !== null || draft.problems.length > 0 || !name.trim()} onClick={save}>
              {busy === 'saving' ? 'Saving…' : workflow ? 'Save changes' : 'Save and turn on'}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy !== null}
              onClick={() => {
                setDraft(null);
              }}
            >
              <Pencil size={15} /> Change what I wrote
            </button>
          </div>
        </div>
      )}
      {error && <Alert>{error}</Alert>}
    </motion.section>
  );
}

function WorkflowCard({
  circle,
  workflow,
  index,
  onEdit,
  onChanged,
}: {
  circle: CircleDetail;
  workflow: WorkflowView;
  index: number;
  onEdit: () => void;
  onChanged: () => void;
}) {
  const now = useNow();
  const [error, setError] = useState<string | null>(null);
  const [showPrompt, setShowPrompt] = useState(false);
  const show = useShowInWorld();
  const point = () => {
    show(routeOf(workflow.plan, workflow.name));
  };
  const unpoint = () => {
    show(null);
  };

  const act = (work: Promise<unknown>) => {
    setError(null);
    work.then(onChanged).catch((err: unknown) => {
      setError(messageOf(err));
    });
  };

  return (
    <motion.article
      className={workflow.enabled ? 'workflow-card' : 'workflow-card off'}
      layout
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.05 }}
      onMouseEnter={point}
      onMouseLeave={unpoint}
      onFocus={point}
      onBlur={unpoint}
    >
      <header className="workflow-head">
        <div>
          <h3>{workflow.name}</h3>
          <p className="meta-line">
            {workflow.enabled ? <span className="tag tag-on">On</span> : <span className="tag">Off</span>}
            <span>
              {workflow.runs === 0 ? 'Not run yet' : `Ran ${workflow.runs} ${workflow.runs === 1 ? 'time' : 'times'}`}
              {workflow.lastRunAt && ` · last ${timeAgo(workflow.lastRunAt, now)}`}
            </span>
            {workflow.author && <span>by {workflow.author}</span>}
          </p>
        </div>
        <Toggle
          on={workflow.enabled}
          label={workflow.enabled ? `Turn off ${workflow.name}` : `Turn on ${workflow.name}`}
          onChange={(on) => {
            act(api.setWorkflow(circle.id, workflow.id, on));
          }}
        />
      </header>

      <ol className="flow flow-compact">
        {workflow.lines.map((line, i) => (
          <li key={line}>
            <span className="flow-num">{i + 1}</span>
            <span>{line}</span>
          </li>
        ))}
      </ol>

      <AnimatePresence>
        {showPrompt && (
          <motion.blockquote className="draft-prompt" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
            {workflow.prompt}
          </motion.blockquote>
        )}
      </AnimatePresence>

      {error && <Alert>{error}</Alert>}

      <footer className="workflow-foot">
        <button type="button" className="btn btn-ghost btn-small" onClick={onEdit}>
          <Pencil size={14} /> Change
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-small"
          onClick={() => {
            setShowPrompt(!showPrompt);
          }}
        >
          {showPrompt ? 'Hide what was written' : 'What was written'}
        </button>
        <a className="btn btn-ghost btn-small" href={href({ page: 'circle', id: circle.id, step: 'activity', workflow: workflow.id })}>
          <History size={14} /> Runs
        </a>
        <button
          type="button"
          className="btn btn-danger-ghost btn-small push-right"
          onClick={() => {
            if (confirm(`Delete “${workflow.name}”?`)) act(api.deleteWorkflow(circle.id, workflow.id));
          }}
        >
          <Trash2 size={14} /> Delete
        </button>
      </footer>
    </motion.article>
  );
}
