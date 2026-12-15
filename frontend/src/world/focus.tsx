import { createContext, useContext } from 'react';
import type { RunView } from '../lib/types';

/** What the panel wants the world to show. */
export type Focus =
  | { kind: 'route'; label: string; steps: string[][]; text: string[] }
  | { kind: 'run'; run: RunView }
  | null;

export const FocusContext = createContext<(focus: Focus) => void>(() => undefined);

/** Lets a panel point at something in the world. */
export const useShowInWorld = () => useContext(FocusContext);
