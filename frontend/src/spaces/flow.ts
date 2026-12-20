import type { PlanStep, SpaceView, TaskView } from './data';

// Workflows as a graph: what comes after what, where each step stands, and what is running.

/** On a phone steps at the same time still have to fit next to each other. */
export function widthOf(id: string, vertical: boolean): number {
  if (vertical) return 190;
  return id === 'start' ? 212 : id === 'end' ? 184 : 252;
}
export interface Point {
  x: number;
  y: number;
}

/** Everything that has to be finished before step `i`, directly or not. */
export function before(steps: PlanStep[], i: number, seen = new Set<number>()): Set<number> {
  for (const a of steps[i]?.after ?? []) {
    if (seen.has(a)) continue;
    seen.add(a);
    before(steps, a, seen);
  }
  return seen;
}

/** A step can't wait for itself, or for something that waits for it. */
export const canFollow = (steps: PlanStep[], step: number, earlier: number) => step !== earlier && !before(steps, earlier).has(step);

/** Steps nobody waits for. */
export const lastSteps = (steps: PlanStep[]) => steps.map((_, i) => i).filter((i) => !steps.some((s) => s.after.includes(i)));

export const withoutStep = (steps: PlanStep[], gone: number): PlanStep[] => {
  const removed = steps[gone];
  return steps
    .map((s) => {
      // Whatever waited for it now waits for what it waited for.
      const after = s.after.includes(gone) ? [...s.after.filter((a) => a !== gone), ...(removed?.after ?? [])] : s.after;
      return { ...s, after: [...new Set(after)].map((a) => (a > gone ? a - 1 : a)) };
    })
    .filter((_, i) => i !== gone);
};

/** The server wants every step after the ones it waits for. */
export function inOrder(steps: PlanStep[]): PlanStep[] {
  const order: number[] = [];
  while (order.length < steps.length) {
    const next = steps.findIndex((s, i) => !order.includes(i) && s.after.every((a) => order.includes(a)));
    if (next < 0) break;
    order.push(next);
  }
  return order.map((i) => steps[i]).flatMap((s) => (s ? [{ ...s, after: s.after.map((a) => order.indexOf(a)) }] : []));
}

/** Places steps in columns (or rows on a phone) by how many steps come before them. */
export function arrange(steps: PlanStep[], sizeOf: (id: string) => number, vertical: boolean): Map<string, Point> {
  const depths: number[] = [];
  const depth = (i: number): number => {
    const known = depths[i];
    if (known !== undefined) return known;
    const found = 1 + Math.max(0, ...(steps[i]?.after ?? []).map(depth));
    depths[i] = found;
    return found;
  };
  const columns: string[][] = [['start']];
  steps.forEach((_, i) => {
    (columns[depth(i)] ??= []).push(`step-${String(i)}`);
  });
  columns.push(['end']);

  const places = new Map<string, Point>();
  if (vertical) {
    let y = 0;
    for (const ids of columns) {
      const across = widthOf('', true) + 16;
      ids.forEach((id, i) => {
        places.set(id, { x: (i - (ids.length - 1) / 2) * across, y });
      });
      y += Math.max(...ids.map(sizeOf)) + 56;
    }
    return places;
  }
  let x = 0;
  columns.forEach((ids) => {
    const gap = 40;
    const tall = ids.reduce((sum, id) => sum + sizeOf(id) + gap, -gap);
    let y = -tall / 2;
    for (const id of ids) {
      places.set(id, { x, y });
      y += sizeOf(id) + gap;
    }
    x += widthOf(ids[0] ?? '', false) + 76;
  });
  steps.forEach((s, i) => {
    if (s.at) places.set(`step-${String(i)}`, s.at);
  });
  return places;
}

/** The tasks of the latest run, by step. Empty when nothing ran lately. */
export function latestRun(view: SpaceView, workflowId: string | null, steps: PlanStep[]): (TaskView | undefined)[] {
  const tasks = workflowId ? view.tasks.filter((t) => t.workflowId === workflowId) : [];
  const newest = tasks.reduce<TaskView | undefined>((a, b) => (a && a.createdAt >= b.createdAt ? a : b), undefined);
  const left = tasks.filter((t) => t.plan.id === newest?.plan.id);
  return steps.map((s) => {
    const at = left.findIndex((t) => t.title === s.title);
    return at < 0 ? undefined : left.splice(at, 1)[0];
  });
}
