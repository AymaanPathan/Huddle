// Huddle's own place in the town. Kept apart from the 3D code so the page can use it without loading 3D.

export const HUDDLE = 'huddle';

export interface HuddleState {
  line: string;
  quote: string | null;
  /** Saying something out loud right now. */
  talking: boolean;
  /** Calling someone, or on the phone with them. */
  onCall: boolean;
}
