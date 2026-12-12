import { EventEmitter } from 'node:events';
import type { Situation } from './ai/tools.js';

export interface SituationEvent {
  callSid: string;
  situation: Situation;
  at: Date;
}

interface HuddleEvents {
  situation: [SituationEvent];
}

/**
 * In-process event bus. The phone agent publishes what it learns;
 * the care-plan engine (Day 5+) subscribes and acts on it.
 */
export const events = new EventEmitter<HuddleEvents>();
