import { useRef, useState } from 'react';
import { draftPlan, savePlan } from '../lib/api';
import type { CarePlan, Overview, Rule } from '../lib/types';

/** Changes to the care plan that are on screen but not saved. */
export interface PlanDraft {
  plan: CarePlan | null;
  notSupported: string[];
  isThinking: boolean;
  isSaving: boolean;
  error: string | null;
  /** Resolves true if the AI understood the request. */
  ask: (request: string) => Promise<boolean>;
  cancel: () => void;
  remove: (rule: Rule) => void;
  save: () => Promise<void>;
  discard: () => void;
}

interface Changes {
  plan: CarePlan;
  /** The saved plan these changes started from. */
  basedOn: number;
  requests: string[];
}

export function usePlanDraft(overview: Overview | null, author: string): PlanDraft {
  const [changes, setChanges] = useState<Changes | null>(null);
  const [notSupported, setNotSupported] = useState<string[]>([]);
  const [busy, setBusy] = useState<'thinking' | 'saving' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);

  const start = (): Changes | null =>
    changes ?? (overview && { plan: overview.plan.current, basedOn: overview.plan.id, requests: [] });

  const ask = async (text: string): Promise<boolean> => {
    const from = start();
    if (!from) return false;
    const controller = new AbortController();
    request.current = controller;
    setBusy('thinking');
    setError(null);
    try {
      const draft = await draftPlan(author, text, from.plan, controller.signal);
      setNotSupported(draft.notSupported);
      const isSame = JSON.stringify(draft.plan) === JSON.stringify(from.plan);
      if (!isSame) setChanges({ ...from, plan: draft.plan, requests: [...from.requests, text] });
      else if (draft.notSupported.length === 0) setError('That is already in the plan, so nothing changed.');
      return true;
    } catch (err) {
      if (!controller.signal.aborted) setError(message(err));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const save = async (): Promise<void> => {
    if (!changes) return;
    setBusy('saving');
    setError(null);
    try {
      await savePlan(author, changes.requests.join('\n'), changes.plan, changes.basedOn);
      setChanges(null);
      setNotSupported([]);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(null);
    }
  };

  const remove = (rule: Rule): void => {
    const from = start();
    if (!from) return;
    const rules = from.plan.rules.filter((r) => r !== rule);
    setChanges({ ...from, plan: { ...from.plan, rules }, requests: [...from.requests, `(Removed: ${rule.when.trigger})`] });
  };

  return {
    plan: changes?.plan ?? null,
    notSupported,
    isThinking: busy === 'thinking',
    isSaving: busy === 'saving',
    error,
    ask,
    save,
    remove,
    cancel: () => {
      request.current?.abort();
    },
    discard: () => {
      setChanges(null);
      setNotSupported([]);
      setError(null);
    },
  };
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : 'Something went wrong. Please try again.';
}
