import { ArrowRight, Pencil, Play, Plus, Sparkles, Trash2 } from 'lucide-react';
import { Fragment, useState } from 'react';
import { Sheet, Toggle } from '../ui/bits';
import { Alert, Choice, Field } from '../ui/fields';
import { nameOf, planFrom, repeatText } from './data';
import type { Actions, PlanStep, SpaceView, Workflow, WorkflowInput } from './data';
import { DayPicker, PeoplePicker, TimeInput, useAction } from './parts';

export interface Editing {
  id: string | null;
  input: WorkflowInput;
  /** What Huddle left out when it wrote this. */
  left?: string[];
}

const emptyStep = (): PlanStep => ({ title: '', details: '', skill: '', people: [], due: null, after: [] });
export const newWorkflow = (): Editing => ({ id: null, input: { name: '', prompt: '', steps: [emptyStep()], repeat: null } });

interface Props {
  view: SpaceView;
  actions: Actions;
  editing: Editing | null;
  onEdit: (editing: Editing | null) => void;
}

export function Workflows({ view, actions, editing, onEdit }: Props) {
  return (
    <div className="space-page">
      <header className="space-head">
        <div>
          <h1>Workflows</h1>
          <p>Things that happen again and again. Huddle starts them on time and asks the right people by itself.</p>
        </div>
        {view.isOwner && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              onEdit(newWorkflow());
            }}
          >
            <Plus size={16} /> New workflow
          </button>
        )}
      </header>
      {view.workflows.length === 0 && (
        <div className="tasks-empty">
          <strong>No workflows yet</strong>
          <p>For example: “Every Tuesday at 19:00 ask Bob to put the bins out. If he can’t, ask Jack.”</p>
        </div>
      )}
      <div className="wf-list">
        {view.workflows.map((w) => (
          <WorkflowRow
            key={w.id}
            workflow={w}
            view={view}
            actions={actions}
            onEdit={() => {
              onEdit({ id: w.id, input: { name: w.name, prompt: w.prompt, steps: w.steps, repeat: w.repeat } });
            }}
          />
        ))}
      </div>
      <Sheet
        open={editing !== null}
        title={editing?.id ? 'Change workflow' : 'New workflow'}
        onClose={() => {
          onEdit(null);
        }}
      >
        {editing && (
          <Editor
            view={view}
            actions={actions}
            start={editing}
            onDone={() => {
              onEdit(null);
            }}
          />
        )}
      </Sheet>
    </div>
  );
}

function WorkflowRow({ workflow, view, actions, onEdit }: { workflow: Workflow; view: SpaceView; actions: Actions; onEdit: () => void }) {
  const { busy, error, run } = useAction();
  const [removing, setRemoving] = useState(false);
  const running = view.tasks.filter((t) => t.workflowId === workflow.id && t.status !== 'done').length;
  return (
    <article className={workflow.enabled ? 'workflow' : 'workflow off'}>
      <header>
        <div>
          <h2>{workflow.name}</h2>
          <p>
            {repeatText(workflow.repeat)}
            {running > 0 && <strong> · running now</strong>}
          </p>
        </div>
        {view.isOwner && workflow.repeat && (
          <Toggle
            on={workflow.enabled}
            label={`Run “${workflow.name}” by itself`}
            onChange={(on) => {
              run(() => actions.setWorkflow(workflow.id, on));
            }}
          />
        )}
      </header>
      <div className="wf-flow">
        {workflow.steps.map((s, i) => (
          <Fragment key={i}>
            {i > 0 && <ArrowRight size={16} className={s.after.length > 0 ? 'flow-arrow' : 'flow-arrow same-time'} />}
            <div className="flow-step">
              <strong>{s.title}</strong>
              <small>
                {s.people.map((id) => nameOf(view, id)).join(', then ')}
                {s.due && `, by ${s.due.time}`}
                {i > 0 && s.after.length === 0 && ', at the same time'}
              </small>
            </div>
          </Fragment>
        ))}
      </div>
      {error && <Alert>{error}</Alert>}
      {view.isOwner && (
        <div className="row">
          <button
            type="button"
            className="btn btn-ghost btn-small"
            disabled={busy}
            onClick={() => {
              run(() => actions.runWorkflow(workflow.id));
            }}
          >
            <Play size={14} /> Start now
          </button>
          <button type="button" className="btn btn-ghost btn-small" onClick={onEdit}>
            <Pencil size={14} /> Change
          </button>
          <button
            type="button"
            className="btn btn-danger-ghost btn-small"
            disabled={busy}
            onClick={() => {
              if (removing) run(() => actions.deleteWorkflow(workflow.id));
              else setRemoving(true);
            }}
          >
            <Trash2 size={14} /> {removing ? 'Yes, delete it' : 'Delete'}
          </button>
        </div>
      )}
    </article>
  );
}

function Editor({ view, actions, start, onDone }: { view: SpaceView; actions: Actions; start: Editing; onDone: () => void }) {
  const [input, setInput] = useState(start.input);
  const [left, setLeft] = useState(start.left ?? []);
  const writing = useAction();
  const saving = useAction();
  const set = (patch: Partial<WorkflowInput>) => {
    setInput((w) => ({ ...w, ...patch }));
  };
  const setStep = (i: number, patch: Partial<PlanStep>) => {
    set({ steps: input.steps.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
  };
  const removeStep = (i: number) => {
    // Later steps that waited for this one now wait for nothing.
    const steps = input.steps
      .filter((_, k) => k !== i)
      .map((s) => ({ ...s, after: s.after.filter((a) => a !== i).map((a) => (a > i ? a - 1 : a)) }));
    set({ steps });
  };
  const write = () => {
    writing.run(async () => {
      const { workflow, notSupported } = await actions.ask(input.prompt, true);
      setLeft(notSupported);
      if (workflow) setInput(planFrom(workflow, input.prompt));
    });
  };
  const ready = input.name.trim() !== '' && input.steps.length > 0 && input.steps.every((s) => s.title.trim() && s.people.length > 0);

  return (
    <div className="sheet-body">
      <div className="write-it">
        <Field
          label="Describe it, and Huddle fills in the rest"
          value={input.prompt}
          multiline
          placeholder="Every weekday at 8:00 ask Bob to walk the dog. If he can’t, ask Daniel."
          onChange={(prompt) => {
            set({ prompt });
          }}
        />
        <button type="button" className="btn btn-ghost btn-small" disabled={writing.busy || !input.prompt.trim()} onClick={write}>
          <Sparkles size={14} /> {writing.busy ? 'Writing it…' : 'Write it for me'}
        </button>
        {writing.error && <Alert>{writing.error}</Alert>}
        {left.length > 0 && <Alert tone="warn">Not included: {left.join('; ')}</Alert>}
      </div>

      <Field
        label="Name"
        value={input.name}
        placeholder="Bins out"
        onChange={(name) => {
          set({ name });
        }}
      />
      <Choice
        label="When does it start?"
        value={input.repeat ? 'repeat' : 'hand'}
        options={[
          ['repeat', 'On certain days'],
          ['hand', 'Only when I start it'],
        ]}
        onChange={(v) => {
          set({ repeat: v === 'hand' ? null : { days: [1, 2, 3, 4, 5], time: '09:00' } });
        }}
      />
      {input.repeat && (
        <div className="stack-small">
          <DayPicker
            value={input.repeat.days}
            onChange={(days) => {
              set({ repeat: { time: input.repeat?.time ?? '09:00', days } });
            }}
          />
          <TimeInput
            label="Huddle starts asking at"
            value={input.repeat.time}
            onChange={(time) => {
              set({ repeat: { days: input.repeat?.days ?? [], time } });
            }}
          />
        </div>
      )}

      {input.steps.map((step, i) => (
        <fieldset key={i} className="wf-step">
          <legend>Step {i + 1}</legend>
          <Field
            label="What has to be done"
            value={step.title}
            placeholder="Put the bins out"
            onChange={(title) => {
              setStep(i, { title });
            }}
          />
          <PeoplePicker
            view={view}
            value={step.people}
            onChange={(people) => {
              setStep(i, { people });
            }}
          />
          <div className="row">
            {i > 0 && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={step.after.length > 0}
                  onChange={(e) => {
                    setStep(i, { after: e.target.checked ? [i - 1] : [] });
                  }}
                />
                <span>Only after the step before is done</span>
              </label>
            )}
            <label className="check">
              <input
                type="checkbox"
                checked={step.due !== null}
                onChange={(e) => {
                  setStep(i, { due: e.target.checked ? { day: 0, time: '18:00' } : null });
                }}
              />
              <span>Has a deadline</span>
            </label>
            {step.due && (
              <TimeInput
                label="Done by"
                value={step.due.time}
                onChange={(time) => {
                  setStep(i, { due: { day: step.due?.day ?? 0, time } });
                }}
              />
            )}
            {input.steps.length > 1 && (
              <button
                type="button"
                className="btn btn-danger-ghost btn-small push-right"
                onClick={() => {
                  removeStep(i);
                }}
              >
                Remove step
              </button>
            )}
          </div>
        </fieldset>
      ))}
      <button
        type="button"
        className="btn btn-ghost btn-small"
        onClick={() => {
          set({ steps: [...input.steps, { ...emptyStep(), after: [input.steps.length - 1] }] });
        }}
      >
        <Plus size={14} /> Add a step
      </button>

      <div className="sheet-foot">
        {saving.error && <Alert>{saving.error}</Alert>}
        <button
          type="button"
          className="btn btn-primary"
          disabled={!ready || saving.busy || input.repeat?.days.length === 0}
          onClick={() => {
            saving.run(() => actions.saveWorkflow(start.id, input), onDone);
          }}
        >
          {saving.busy ? 'Saving…' : 'Save workflow'}
        </button>
      </div>
    </div>
  );
}
