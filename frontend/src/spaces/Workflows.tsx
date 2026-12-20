import { Background, BackgroundVariant, Controls, Handle, MarkerType, Position, ReactFlow, ReactFlowProvider, useReactFlow } from '@xyflow/react';
import type { Connection, Edge, Node, NodeProps, OnEdgesChange, OnNodesChange } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { CalendarClock, Check, CircleAlert, Clock, Flag, LayoutGrid, MousePointerClick, Play, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { createContext, use, useEffect, useState, useSyncExternalStore } from 'react';
import type { ReactNode, SyntheticEvent } from 'react';
import { Avatar, Toggle } from '../ui/bits';
import { Alert, Choice, Field } from '../ui/fields';
import { nameOf, planFrom, repeatText } from './data';
import type { Actions, PlanStep, SpaceView, TaskView, Workflow, WorkflowInput } from './data';
import { arrange, canFollow, inOrder, lastSteps, latestRun, widthOf, withoutStep } from './flow';
import { DayPicker, PeoplePicker, TimeInput, useAction } from './parts';

export interface Editing {
  id: string | null;
  input: WorkflowInput;
  /** What Huddle left out when it wrote this. */
  left?: string[];
}
/** Unsaved changes by workflow id. A new one is under "new". */
export type Drafts = Partial<Record<string, Editing>>;

const emptyStep = (): PlanStep => ({ title: '', details: '', skill: '', people: [], due: null, after: [] });
const newWorkflow = (): Editing => ({ id: null, input: { name: '', prompt: '', steps: [], repeat: null } });
const openFor = (w: Workflow): Editing => ({ id: w.id, input: { name: w.name, prompt: w.prompt, steps: w.steps, repeat: w.repeat } });

interface Props {
  view: SpaceView;
  actions: Actions;
  drafts: Drafts;
  onDraft: (key: string, draft: Editing | null) => void;
}

export function Workflows({ view, actions, drafts, onDraft }: Props) {
  const [picked, setPicked] = useState<string | null>(drafts.new ? 'new' : null);
  const saved = view.workflows.find((w) => w.id === picked);
  const key = picked === 'new' && drafts.new ? 'new' : (saved ?? view.workflows[0])?.id;
  const workflow = view.workflows.find((w) => w.id === key);
  const editing = key ? (drafts[key] ?? (workflow && openFor(workflow))) : undefined;

  const startNew = () => {
    if (!drafts.new) onDraft('new', newWorkflow());
    setPicked('new');
  };

  return (
    <div className="wf-page">
      <nav className="wf-tabs" aria-label="Workflows">
        {view.workflows.map((w) => {
          const running = view.tasks.some((t) => t.workflowId === w.id && t.status !== 'done');
          return (
            <button
              key={w.id}
              type="button"
              className={w.id === key ? 'on' : ''}
              aria-current={w.id === key ? 'page' : undefined}
              onClick={() => {
                setPicked(w.id);
              }}
            >
              <i className={running ? 'running' : w.enabled && w.repeat ? 'ready' : ''} />
              {w.name}
              {drafts[w.id] && <small>Edited</small>}
            </button>
          );
        })}
        {drafts.new && (
          <button type="button" className={key === 'new' ? 'on' : ''} onClick={startNew}>
            <i />
            {drafts.new.input.name || 'New workflow'}
            <small>Not saved</small>
          </button>
        )}
        {view.isOwner && !drafts.new && (
          <button type="button" className="wf-new" onClick={startNew}>
            <Plus size={14} /> New workflow
          </button>
        )}
      </nav>
      {key && editing ? (
        <ReactFlowProvider key={key}>
          <Builder
            view={view}
            actions={actions}
            workflow={workflow}
            editing={editing}
            dirty={drafts[key] !== undefined}
            onEdit={(next) => {
              onDraft(key, next);
            }}
            onSaved={(id) => {
              onDraft(key, null);
              setPicked(id);
            }}
          />
        </ReactFlowProvider>
      ) : (
        <div className="wf-none">
          <h2>No workflows yet</h2>
          <p>A workflow is something that happens again and again. Huddle starts it on time, asks each person in turn, and moves on when a step is done.</p>
          {view.isOwner && (
            <button type="button" className="btn btn-primary" onClick={startNew}>
              <Plus size={15} /> New workflow
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ── Nodes ────────────────────────────────────────────────────

interface FlowData {
  view: SpaceView;
  input: WorkflowInput;
  run: (TaskView | undefined)[];
  editable: boolean;
  vertical: boolean;
  onAddAfter: (step: number | null) => void;
}
const FlowContext = createContext<FlowData | null>(null);
function useFlow(): FlowData {
  const data = use(FlowContext);
  if (!data) throw new Error('outside a workflow');
  return data;
}

function AddAfter({ step }: { step: number | null }) {
  const { editable, vertical, onAddAfter } = useFlow();
  if (!editable) return null;
  return (
    <button
      type="button"
      className={`nodrag nopan node-add${vertical ? ' below' : ''}`}
      aria-label="Add a step after this"
      title="Add a step after this"
      onClick={(e) => {
        e.stopPropagation();
        onAddAfter(step);
      }}
    >
      <Plus size={13} />
    </button>
  );
}

function StartNode({ selected }: NodeProps) {
  const { input, vertical } = useFlow();
  return (
    <div className={`node node-start${selected ? ' selected' : ''}`}>
      <span className="node-icon">{input.repeat ? <CalendarClock size={16} /> : <MousePointerClick size={16} />}</span>
      <div>
        <small>Starts</small>
        <strong>{input.repeat ? repeatText(input.repeat) : 'When you press Run'}</strong>
      </div>
      <Handle type="source" position={vertical ? Position.Bottom : Position.Right} />
      <AddAfter step={null} />
    </div>
  );
}

function EndNode() {
  const { vertical } = useFlow();
  return (
    <div className="node node-end">
      <Handle type="target" position={vertical ? Position.Top : Position.Left} isConnectable={false} />
      <span className="node-icon">
        <Flag size={15} />
      </span>
      <div>
        <strong>Finished</strong>
        <small>All steps are done</small>
      </div>
    </div>
  );
}

const ANSWERS = { yes: 'Said yes', no: 'Said no', silence: 'No answer', failed: 'Not reached' } as const;

function stateOf(task: TaskView | undefined): { name: string; label: string } | null {
  if (!task) return null;
  if (task.status === 'done') return { name: 'done', label: 'Done' };
  if (task.late) return { name: 'late', label: 'Late' };
  if (task.status === 'accepted') return { name: 'accepted', label: 'Doing it' };
  if (task.status === 'asking') return { name: 'asking', label: 'Asking' };
  if (task.status === 'stuck') return { name: 'late', label: 'Needs you' };
  return { name: 'waiting', label: 'Waiting' };
}

function StepNode({ data, selected }: NodeProps<Node<{ index: number }>>) {
  const { view, input, run, vertical } = useFlow();
  const step = input.steps[data.index];
  if (!step) return null;
  const task = run[data.index];
  const state = stateOf(task);
  // Someone outside the plan may have been asked too.
  const people = [...new Set([...step.people, ...(task?.tries.map((t) => t.member) ?? [])])];
  return (
    <div className={`node node-step${selected ? ' selected' : ''}${state ? ` is-${state.name}` : ''}`}>
      <Handle type="target" position={vertical ? Position.Top : Position.Left} />
      <header>
        <strong className={step.title ? '' : 'missing'}>{step.title || 'What has to be done?'}</strong>
        {state && (
          <span className="node-state">
            {state.name === 'done' && <Check size={12} />}
            {state.label}
          </span>
        )}
      </header>
      {people.length === 0 ? (
        <p className="node-missing">
          <CircleAlert size={13} /> Choose who to ask
        </p>
      ) : (
        <ol>
          {people.map((id, i) => {
            const answer = task?.tries.findLast((t) => t.member === id);
            return (
              <li key={id} className={answer ? `answer-${answer.answer ?? 'asked'}` : ''}>
                <Avatar name={view.members.find((m) => m.id === id)?.name ?? '?'} size={22} />
                <span>
                  {i === 0 ? 'Ask ' : 'If not, ask '}
                  <b>{nameOf(view, id)}</b>
                </span>
                {answer && <small>{answer.answer ? ANSWERS[answer.answer] : 'Asked…'}</small>}
              </li>
            );
          })}
        </ol>
      )}
      {step.due && (
        <footer>
          <Clock size={12} /> Done by {step.due.time}
          {step.due.day > 0 && `, ${step.due.day === 1 ? 'the next day' : `${String(step.due.day)} days later`}`}
        </footer>
      )}
      <Handle type="source" position={vertical ? Position.Bottom : Position.Right} />
      <AddAfter step={data.index} />
    </div>
  );
}

const NODES = { start: StartNode, step: StepNode, end: EndNode };
const idOf = (i: number) => `step-${String(i)}`;
const indexOf = (id: string) => (id.startsWith('step-') ? Number(id.slice(5)) : -1);

const narrow = window.matchMedia('(max-width: 900px)');
const useNarrow = () =>
  useSyncExternalStore(
    (changed) => {
      narrow.addEventListener('change', changed);
      return () => {
        narrow.removeEventListener('change', changed);
      };
    },
    () => narrow.matches,
  );

// ── The builder ──────────────────────────────────────────────

interface BuilderProps {
  view: SpaceView;
  actions: Actions;
  workflow: Workflow | undefined;
  editing: Editing;
  dirty: boolean;
  onEdit: (editing: Editing | null) => void;
  onSaved: (id: string) => void;
}

function Builder({ view, actions, workflow, editing, dirty, onEdit, onSaved }: BuilderProps) {
  const { input } = editing;
  const { steps } = input;
  const editable = view.isOwner;
  const vertical = useNarrow();
  const { fitView } = useReactFlow();
  const [selected, setSelected] = useState<string | null>(null);
  const [sizes, setSizes] = useState<Record<string, { width: number; height: number }>>({});
  const [removing, setRemoving] = useState(false);
  const { busy, error, run: act } = useAction();

  const edit = (patch: Partial<WorkflowInput>) => {
    onEdit({ ...editing, input: { ...input, ...patch } });
  };
  const setStep = (i: number, patch: Partial<PlanStep>) => {
    edit({ steps: steps.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
  };
  const addAfter = (i: number | null) => {
    // At the beginning it goes in front of the steps that started first.
    const added = { ...emptyStep(), after: i === null ? [] : [i] };
    const rest = i === null ? steps.map((s) => (s.after.length === 0 ? { ...s, after: [steps.length] } : s)) : steps;
    edit({ steps: [...rest, added].map((s) => ({ ...s, at: undefined })) });
    setSelected(idOf(steps.length));
  };
  const removeStep = (i: number) => {
    edit({ steps: withoutStep(steps, i) });
    setSelected(null);
  };

  const run = latestRun(view, editing.id, steps);
  const places = arrange(steps, (id) => sizes[id]?.height ?? 130, vertical);
  const node = (id: string, type: keyof typeof NODES, index = -1): Node => ({
    id,
    type,
    position: places.get(id) ?? { x: 0, y: 0 },
    data: { index },
    width: widthOf(id, vertical),
    selected: selected === id,
    draggable: editable && !vertical && type === 'step',
    deletable: editable && type === 'step',
    selectable: type !== 'end',
    ...(sizes[id] && { measured: sizes[id] }),
  });
  const nodes = [node('start', 'start'), ...steps.map((_, i) => node(idOf(i), 'step', i)), node('end', 'end')];

  const edge = (source: string, target: string, deletable: boolean): Edge => {
    const from = run[indexOf(source)];
    const to = run[indexOf(target)];
    const passed = from?.status === 'done' || (source === 'start' && to !== undefined);
    const active = passed && to !== undefined && to.status !== 'done' && to.status !== 'waiting';
    return {
      id: `${source}>${target}`,
      source,
      target,
      type: 'smoothstep',
      pathOptions: { borderRadius: 12 },
      deletable: editable && deletable,
      selected: selected === `${source}>${target}`,
      animated: active,
      className: passed ? 'edge-passed' : '',
      markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color: passed ? '#12875a' : '#9aa4b0' },
    } as Edge;
  };
  const edges = [
    ...steps.flatMap((s, i) => (s.after.length > 0 ? s.after.map((a) => edge(idOf(a), idOf(i), true)) : [edge('start', idOf(i), false)])),
    ...(steps.length > 0 ? lastSteps(steps).map((i) => edge(idOf(i), 'end', false)) : [edge('start', 'end', false)]),
  ];

  // One thing is selected at a time: a step, the start, or a line.
  const select = (changes: { type: string; id?: string; selected?: boolean }[]) => {
    for (const { type, id, selected: on } of changes) if (type === 'select' && id) setSelected((now) => (on ? id : now === id ? null : now));
  };
  const onNodesChange: OnNodesChange = (batch) => {
    const changes = batch.toArray();
    const measured = changes.flatMap((c) => (c.type === 'dimensions' && c.dimensions ? [[c.id, c.dimensions] as const] : []));
    if (measured.length > 0) setSizes((old) => ({ ...old, ...Object.fromEntries(measured) }));
    const moved = new Map(changes.flatMap((c) => (c.type === 'position' && c.position && c.dragging ? [[c.id, c.position] as const] : [])));
    if (moved.size > 0) edit({ steps: steps.map((s, i) => (moved.has(idOf(i)) ? { ...s, at: moved.get(idOf(i)) } : s)) });
    select(changes);
  };
  const onEdgesChange: OnEdgesChange = (batch) => {
    select(batch.toArray());
  };
  const valid = ({ source, target }: Connection | Edge) => {
    const to = indexOf(target);
    return to >= 0 && (source === 'start' || canFollow(steps, to, indexOf(source)));
  };
  const onConnect = ({ source, target }: Connection) => {
    const to = indexOf(target);
    const from = indexOf(source);
    setStep(to, { after: from < 0 ? [] : [...new Set([...(steps[to]?.after ?? []), from])] });
  };

  // Show everything again when steps come or go, and once the sizes are known.
  const shape = `${String(steps.length)}${String(vertical)}${String(Object.keys(sizes).length)}`;
  // An open step comes to the middle of the space its form leaves.
  const inspecting = editable && selected && (selected === 'start' || indexOf(selected) >= 0) ? selected : null;
  useEffect(() => {
    const side = vertical ? '20px' : '48px';
    void fitView({
      padding: { top: '56px', left: side, right: inspecting && !vertical ? '396px' : side, bottom: inspecting && vertical ? '55%' : '84px' },
      ...(inspecting && { nodes: [{ id: inspecting }] }),
      maxZoom: 1,
      duration: 250,
    });
  }, [fitView, shape, inspecting, vertical]);

  const missing = !input.name.trim()
    ? 'Give it a name'
    : steps.length === 0
      ? 'Add a step'
      : steps.some((s) => !s.title.trim())
        ? 'A step needs a title'
        : steps.some((s) => s.people.length === 0)
          ? 'A step has nobody to ask'
          : input.repeat?.days.length === 0
            ? 'Choose at least one day'
            : null;
  const running = run.some((t) => t && t.status !== 'done');
  const step = steps[indexOf(selected ?? '')];

  return (
    <div className="wf-builder">
      <div className="wf-bar">
        <input
          className="wf-name"
          aria-label="Name of the workflow"
          value={input.name}
          readOnly={!editable}
          placeholder="Name this workflow"
          onChange={(e) => {
            edit({ name: e.target.value });
          }}
        />
        {editable && (
          <div className="wf-tools">
            {workflow?.repeat && !dirty && (
              <label className="wf-switch">
                <Toggle
                  on={workflow.enabled}
                  label={`Run “${workflow.name}” by itself`}
                  onChange={(on) => {
                    act(() => actions.setWorkflow(workflow.id, on));
                  }}
                />
                {workflow.enabled ? 'On' : 'Off'}
              </label>
            )}
            <button
              type="button"
              className="icon-button"
              aria-label="Delete this workflow"
              title="Delete"
              disabled={busy}
              onClick={() => {
                if (!workflow) onEdit(null);
                else setRemoving(true);
              }}
            >
              <Trash2 size={15} />
            </button>
            {dirty ? (
              <>
                {missing && <span className="wf-missing">{missing}</span>}
                {workflow && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => {
                      onEdit(null);
                      setSelected(null);
                    }}
                  >
                    Discard
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={missing !== null || busy}
                  onClick={() => {
                    act(async () => {
                      const { id } = await actions.saveWorkflow(editing.id, { ...input, steps: inOrder(steps) });
                      setSelected(null);
                      onSaved(id);
                    });
                  }}
                >
                  {busy ? 'Saving…' : 'Save'}
                </button>
              </>
            ) : (
              workflow && (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() => {
                    act(() => actions.runWorkflow(workflow.id));
                  }}
                >
                  <Play size={14} /> {running ? 'Run again' : 'Run now'}
                </button>
              )
            )}
          </div>
        )}
      </div>
      {removing && workflow && (
        <div className="wf-notice">
          <span>Delete “{workflow.name}”? Tasks it already started stay.</span>
          <button
            type="button"
            className="btn btn-danger-ghost btn-small"
            disabled={busy}
            onClick={() => {
              act(async () => {
                await actions.deleteWorkflow(workflow.id);
                onEdit(null);
              });
            }}
          >
            Yes, delete it
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-small"
            onClick={() => {
              setRemoving(false);
            }}
          >
            Keep it
          </button>
        </div>
      )}
      {error && <Alert>{error}</Alert>}
      {editing.left && editing.left.length > 0 && <Alert tone="warn">Huddle left this out: {editing.left.join('; ')}</Alert>}

      <div className="wf-canvas">
        <FlowContext value={{ view, input, run, editable, vertical, onAddAfter: addAfter }}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={NODES}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            isValidConnection={valid}
            onNodesDelete={(gone) => {
              const i = indexOf(gone[0]?.id ?? '');
              if (i >= 0) removeStep(i);
            }}
            onEdgesDelete={(gone) => {
              // Removing a step also removes its lines, and that is already handled.
              const [only] = gone;
              if (!only || (selected && [only.source, only.target].includes(selected))) return;
              const to = indexOf(only.target);
              setStep(to, { after: steps[to]?.after.filter((a) => a !== indexOf(only.source)) ?? [] });
            }}
            nodesConnectable={editable}
            selectNodesOnDrag={false}
            onPaneClick={() => {
              setSelected(null);
            }}
            minZoom={0.3}
            maxZoom={1.6}
            proOptions={{ hideAttribution: false }}
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1.4} color="#cdd3da" />
            <Controls showInteractive={false} position="top-left" orientation="horizontal" />
          </ReactFlow>
        </FlowContext>
        {editable && steps.some((s) => s.at) && !vertical && (
          <button
            type="button"
            className="btn btn-ghost btn-small wf-tidy"
            onClick={() => {
              edit({ steps: steps.map((s) => ({ ...s, at: undefined })) });
            }}
          >
            <LayoutGrid size={13} /> Tidy up
          </button>
        )}
        {editable && (
          <Writer
            key={editing.id ?? 'new'}
            prompt={input.prompt}
            isNew={steps.length === 0}
            onWrite={async (text) => {
              const { workflow: plan, notSupported } = await actions.ask(text, true);
              if (!plan) throw new Error(notSupported.join('; ') || 'Huddle couldn’t make a workflow from this.');
              const next = planFrom(plan, text);
              setSelected(null);
              onEdit({ id: editing.id, input: { ...next, name: input.name || next.name }, left: notSupported });
            }}
          />
        )}
        {editable && selected === 'start' && (
          <Inspector
            title="When it starts"
            onClose={() => {
              setSelected(null);
            }}
          >
            <StartFields input={input} edit={edit} />
          </Inspector>
        )}
        {editable && step && (
          <Inspector
            key={selected}
            title="Step"
            onClose={() => {
              setSelected(null);
            }}
          >
            <StepFields view={view} steps={steps} index={indexOf(selected ?? '')} step={step} setStep={setStep} onRemove={removeStep} />
          </Inspector>
        )}
      </div>
    </div>
  );
}

/** Says the whole workflow in words, and Huddle draws it. */
function Writer({ prompt, isNew, onWrite }: { prompt: string; isNew: boolean; onWrite: (text: string) => Promise<void> }) {
  const [text, setText] = useState(prompt);
  const [open, setOpen] = useState(isNew);
  const { busy, error, run } = useAction();
  if (!open) {
    return (
      <button
        type="button"
        className="btn btn-ghost wf-writer-closed"
        onClick={() => {
          setOpen(true);
        }}
      >
        <Sparkles size={14} /> Describe it in words
      </button>
    );
  }
  const submit = (e: SyntheticEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    run(
      () => onWrite(text),
      () => {
        setOpen(false);
      },
    );
  };
  return (
    <form className="wf-writer" onSubmit={submit}>
      {error && <Alert>{error}</Alert>}
      <textarea
        rows={3}
        value={text}
        autoFocus
        disabled={busy}
        aria-label="Describe the workflow"
        placeholder="Every Saturday at 9 ask Bob to buy the groceries, or Rosa if he can’t. Then ask Jack to bring them over."
        onChange={(e) => {
          setText(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) submit(e);
        }}
      />
      <div className="row">
        <small>{isNew ? 'Or press + on the canvas to build it yourself.' : 'This replaces the steps above. Nothing is saved until you press Save.'}</small>
        <button
          type="button"
          className="btn btn-ghost btn-small push-right"
          onClick={() => {
            setOpen(false);
          }}
        >
          Close
        </button>
        <button type="submit" className="btn btn-primary btn-small" disabled={busy || !text.trim()}>
          <Sparkles size={13} /> {busy ? 'Drawing…' : 'Draw it'}
        </button>
      </div>
    </form>
  );
}

function Inspector({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <aside className="wf-inspector" aria-label={title}>
      <header>
        <h3>{title}</h3>
        <button type="button" className="icon-button small quiet" aria-label="Close" onClick={onClose}>
          <X size={15} />
        </button>
      </header>
      {children}
    </aside>
  );
}

function StartFields({ input, edit }: { input: WorkflowInput; edit: (patch: Partial<WorkflowInput>) => void }) {
  const { repeat } = input;
  return (
    <>
      <Choice
        label="Start"
        value={repeat ? 'repeat' : 'hand'}
        options={[
          ['repeat', 'On certain days'],
          ['hand', 'By hand'],
        ]}
        onChange={(v) => {
          edit({ repeat: v === 'hand' ? null : { days: [1, 2, 3, 4, 5], time: '09:00' } });
        }}
      />
      {repeat && (
        <>
          <DayPicker
            value={repeat.days}
            onChange={(days) => {
              edit({ repeat: { ...repeat, days } });
            }}
          />
          <TimeInput
            label="At"
            value={repeat.time}
            onChange={(time) => {
              edit({ repeat: { ...repeat, time } });
            }}
          />
        </>
      )}
    </>
  );
}

interface StepFieldsProps {
  view: SpaceView;
  steps: PlanStep[];
  index: number;
  step: PlanStep;
  setStep: (i: number, patch: Partial<PlanStep>) => void;
  onRemove: (i: number) => void;
}

function StepFields({ view, steps, index, step, setStep, onRemove }: StepFieldsProps) {
  const set = (patch: Partial<PlanStep>) => {
    setStep(index, patch);
  };
  const { due } = step;
  const possible = steps.map((s, i) => ({ title: s.title, i })).filter(({ i }) => canFollow(steps, index, i));
  return (
    <>
      <Field
        label="What has to be done"
        value={step.title}
        autoFocus={!step.title}
        placeholder="Buy the groceries"
        onChange={(title) => {
          set({ title });
        }}
      />
      <Field
        label="Details they need"
        value={step.details}
        multiline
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
      <div className="field">
        <span className="field-label">Deadline</span>
        <div className="row">
          <label className="check">
            <input
              type="checkbox"
              checked={due !== null}
              onChange={(e) => {
                set({ due: e.target.checked ? { day: 0, time: '18:00' } : null });
              }}
            />
            <span>Has to be done by</span>
          </label>
          {due && (
            <TimeInput
              label=""
              value={due.time}
              onChange={(time) => {
                set({ due: { ...due, time } });
              }}
            />
          )}
        </div>
      </div>
      {possible.length > 0 && (
        <div className="field">
          <span className="field-label">Waits for</span>
          {possible.map(({ title, i }) => (
            <label key={i} className="check">
              <input
                type="checkbox"
                checked={step.after.includes(i)}
                onChange={(e) => {
                  set({ after: e.target.checked ? [...step.after, i] : step.after.filter((a) => a !== i) });
                }}
              />
              <span>{title || 'A step without a title'}</span>
            </label>
          ))}
        </div>
      )}
      <button
        type="button"
        className="btn btn-danger-ghost btn-small"
        onClick={() => {
          onRemove(index);
        }}
      >
        <Trash2 size={14} /> Remove this step
      </button>
    </>
  );
}
