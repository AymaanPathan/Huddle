import { Background, BackgroundVariant, Controls, Handle, MarkerType, Position, ReactFlow } from '@xyflow/react';
import type { Edge, Node, NodeProps, ReactFlowInstance } from '@xyflow/react';
import { Check, MessageSquareText, Mic, Moon, Phone, PhoneForwarded, Siren, Zap } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useMemo, useRef } from 'react';
import type { DashboardContact, LiveIncident } from '../lib/types';
import type { Graph, Step, StepKind } from './graph';

const WIDTH = 256;
const LANE = 336;
const GAP = 52;
/** Below this width, show the main path and let the person pan to the rest. */
const NARROW = 700;

const ICONS: Record<StepKind, LucideIcon> = {
  when: Zap,
  check: Moon,
  ring: Phone,
  text: MessageSquareText,
  say: Mic,
  join: PhoneForwarded,
  alert: Siren,
  done: Check,
};

interface StepData extends Record<string, unknown> {
  step: Step;
  contacts: DashboardContact[];
  live: LiveIncident | null;
}
type StepNode = Node<StepData, 'step'>;

function heightOf(step: Step): number {
  const title = Math.ceil(step.title.length / 28) * 20;
  const detail = step.detail ? Math.ceil(step.detail.length / 34) * 18 + 3 : 0;
  const people = step.people ? step.people.length * 34 + 6 : 0;
  return 28 + title + detail + people;
}

/** Places steps down the page, leaving room for tall ones. */
function positions(steps: Step[]): Map<string, { x: number; y: number }> {
  const rows = [...new Set(steps.map((s) => s.order))].filter(Number.isInteger).sort((a, b) => a - b);
  const tops = new Map<number, number>();
  let y = 0;
  for (const row of rows) {
    tops.set(row, y);
    y += Math.max(...steps.filter((s) => s.order === row).map(heightOf)) + GAP;
  }
  return new Map(
    steps.map((s) => {
      const above = tops.get(Math.floor(s.order)) ?? 0;
      const below = tops.get(Math.ceil(s.order)) ?? y;
      return [s.id, { x: s.lane * LANE, y: above + (below - above) * (s.order % 1) }];
    }),
  );
}

function StepBox({ data: { step, contacts, live } }: NodeProps<StepNode>) {
  const Icon = ICONS[step.kind];
  const stateOf = (id: string): 'ringing' | 'charge' | null => {
    if (step.kind !== 'ring' || !live) return null;
    if (live.claimedBy === id) return 'charge';
    return live.ringing.includes(id) ? 'ringing' : null;
  };
  const isActive =
    live !== null &&
    (step.kind === 'when' ||
      (step.kind === 'join' && live.claimedBy !== null) ||
      (step.people ?? []).some((p) => stateOf(p.id) !== null));

  return (
    <div className="step" data-kind={step.kind} data-active={isActive}>
      <Handle type="target" position={Position.Top} id="top" />
      <Handle type="target" position={Position.Left} id="left" />
      <Handle type="target" position={Position.Right} id="right" />
      <div className="step-head">
        <span className="step-icon">
          <Icon size={16} strokeWidth={2} aria-hidden="true" />
        </span>
        <div>
          <strong>{step.title}</strong>
          {step.detail && <p>{step.detail}</p>}
        </div>
      </div>
      {step.people && (
        <ul>
          {step.people.map(({ id, note }) => {
            const contact = contacts.find((c) => c.id === id);
            const state = stateOf(id);
            const isMissing = !contact?.phone;
            const text = state === 'ringing' ? 'ringing' : state === 'charge' ? 'in charge' : isMissing ? 'no number' : note;
            return (
              <li key={id} data-state={state ?? (isMissing ? 'missing' : undefined)}>
                <span>{contact?.name ?? id}</span>
                {text && <small>{text}</small>}
              </li>
            );
          })}
        </ul>
      )}
      <Handle type="source" position={Position.Bottom} id="bottom" />
      <Handle type="source" position={Position.Left} id="out-left" />
      <Handle type="source" position={Position.Right} id="out-right" />
    </div>
  );
}

const nodeTypes = { step: StepBox };

interface Props {
  /** A Graph as JSON, so it is only redrawn when it is really different. */
  drawing: string;
  contacts: DashboardContact[];
  /** The incident this workflow is running right now, if any. */
  live: LiveIncident | null;
}

export function Canvas({ drawing, contacts, live }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const graph = useMemo(() => JSON.parse(drawing) as Graph, [drawing]);
  const nodes = useMemo((): StepNode[] => {
    const places = positions(graph.steps);
    return graph.steps.map((step) => ({
      id: step.id,
      type: 'step',
      position: places.get(step.id) ?? { x: 0, y: 0 },
      width: WIDTH,
      data: { step, contacts, live },
    }));
  }, [graph, contacts, live]);

  const edges = useMemo((): Edge[] => {
    const lanes = new Map(graph.steps.map((s) => [s.id, s.lane]));
    return graph.links.map(({ from, to, label }) => {
      const shift = (lanes.get(to) ?? 0) - (lanes.get(from) ?? 0);
      const isSideways = Math.abs(shift) >= 1;
      const isActive = live !== null && (from === 'when' || (to === 'join' && live.claimedBy !== null));
      return {
        id: `${from}-${to}`,
        source: from,
        target: to,
        sourceHandle: isSideways ? (shift > 0 ? 'out-right' : 'out-left') : 'bottom',
        targetHandle: isSideways ? (shift > 0 ? 'left' : 'right') : 'top',
        type: 'smoothstep',
        label,
        animated: isActive,
        className: isActive ? 'edge-active' : '',
        markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color: '#6b8691' },
      };
    });
  }, [graph, live]);

  /** Shows the whole drawing if it can be read at that size. Otherwise starts at the top. */
  const placeView = (flow: ReactFlowInstance<StepNode>): void => {
    const box = frame.current?.getBoundingClientRect();
    if (!box) return;
    if (box.width < NARROW) {
      const zoom = 0.9;
      const start = flow.getNode('when')?.position.x ?? 0;
      void flow.setViewport({ x: (box.width - WIDTH * zoom) / 2 - start * zoom, y: 20, zoom });
      return;
    }
    const { x, width, height } = flow.getNodesBounds(flow.getNodes());
    const zoom = Math.max(0.74, Math.min(1, (box.width - 80) / width, (box.height - 40) / height));
    void flow.setViewport({
      x: (box.width - width * zoom) / 2 - x * zoom,
      y: Math.max(18, (box.height - height * zoom) / 2),
      zoom,
    });
  };

  return (
    <div className="canvas" ref={frame}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onInit={placeView}
        minZoom={0.35}
        maxZoom={1.6}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable={false}
        zoomOnScroll={false}
        panOnScroll
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.3} color="#2a3d47" />
        <Controls showInteractive={false} position="top-right" />
      </ReactFlow>
    </div>
  );
}
