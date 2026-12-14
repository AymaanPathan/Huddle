import type { Overview, ParentStatus } from './types';
import { timeAgo } from './time';

export function nameOf(overview: Overview, id: string | null | undefined): string {
  return overview.contacts.find((c) => c.id === id)?.name ?? 'Someone in the family';
}

export function names(overview: Overview, ids: readonly string[]): string {
  return new Intl.ListFormat('en-GB').format(ids.map((id) => nameOf(overview, id)));
}

/** Calm: nothing to do. Warm: happening now. Alert: needs a person. Unknown: we can't say. */
export type Mood = 'calm' | 'warm' | 'alert' | 'unknown';

export function mood(status: ParentStatus): Mood {
  switch (status.kind) {
    case 'emergency':
    case 'needs_attention':
      return 'alert';
    case 'on_call':
    case 'unwell':
    case 'handled': // Reached, but not known to be well.
    case 'asked':
      return 'warm';
    case 'fine':
    case 'resolved':
      return 'calm';
    case 'heard':
    case 'quiet':
    case 'never':
      return 'unknown';
  }
}

export interface Headline {
  title: string;
  detail: string;
}

export function headline(overview: Overview, now: Date): Headline {
  const { parent, status, live } = overview;
  const who = parent.address;
  const when = status.at ? timeAgo(status.at, now) : '';

  switch (status.kind) {
    case 'emergency': {
      const detail = status.summary ?? '';
      if (live?.status === 'connected') return { title: `${nameOf(overview, live.claimedBy)} is talking to ${who}.`, detail };
      if (live?.status === 'claimed') return { title: `${nameOf(overview, live.claimedBy)} is taking charge.`, detail };
      return { title: `${who} needs help.`, detail };
    }
    case 'needs_attention':
      return {
        title: `Please check on ${who}.`,
        detail: `${status.summary ?? 'There was an emergency.'} Huddle can't confirm that anyone has spoken to ${who} since (${when}).`,
      };
    case 'handled':
      return { title: `${nameOf(overview, status.contactId)} reached ${who}.`, detail: `${status.summary ?? ''} They spoke ${when}. Ask ${nameOf(overview, status.contactId)} how things are now.` };
    case 'resolved':
      return {
        title: `${who}'s emergency is over.`,
        detail: `${status.summary ?? ''} ${nameOf(overview, status.contactId)} marked it as done ${when}.`,
      };
    case 'asked':
      return { title: `${who} asked for something.`, detail: `${status.summary ?? ''} Last spoke ${when}.` };
    case 'on_call':
      return live
        ? { title: `${who} wants to talk to ${names(overview, live.steps[0] ?? [])}.`, detail: 'Huddle is connecting them now.' }
        : { title: `${who} is talking with Huddle.`, detail: 'You can follow the conversation below as it happens.' };
    case 'unwell':
      return { title: `${who} isn't feeling great.`, detail: `${status.summary ?? ''} Last spoke ${when}.` };
    case 'fine':
      return { title: `${who} is doing fine.`, detail: `${status.summary ?? ''} Last spoke ${when}.` };
    case 'heard':
      return { title: `${who} spoke with Huddle.`, detail: `That was ${when}. Read the conversation to see how it went.` };
    case 'quiet':
      return { title: `It's been quiet.`, detail: `${who} last spoke with Huddle ${when}. That isn't a warning, but a call might be nice.` };
    case 'never':
      return {
        title: `Waiting for the first call.`,
        detail: `When ${who} calls the Huddle number, you'll see here how things are going.`,
      };
  }
}
