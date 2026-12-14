import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { huddleAction } from '../lib/api';
import { nameOf } from '../lib/people';
import { timeAgo } from '../lib/time';
import type { DashboardContact, Huddle, Overview } from '../lib/types';

const TITLES: Record<Huddle['type'], string> = {
  emergency: 'Emergency',
  medical: 'Very unwell',
  talk: 'Wants to talk',
  medicine: 'Medicine',
  ride: 'Ride',
  bill: 'Bill',
  doctor_visit: 'Doctor visit',
  errand: 'Errand',
  lonely: 'Would like company',
};
const URGENCY = { urgent: 'Urgent', today: 'Today', whenever: 'Whenever' } as const;

function statusOf(huddle: Huddle, overview: Overview): string {
  const owner = huddle.owner ? nameOf(overview, huddle.owner) : null;
  const wasTexted = overview.events.some((e) => e.incidentId === huddle.id && e.type === 'sms');
  switch (huddle.status) {
    case 'finding':
      return 'Calling the family now';
    case 'connected':
      return `${owner ?? 'Someone'} is talking to ${overview.parent.address}`;
    case 'taken':
      return huddle.type === 'emergency' || huddle.type === 'medical'
        ? `${owner ?? 'Someone'} took charge. Mark it done once all is well.`
        : `${owner ?? 'Someone'} has it`;
    case 'waiting': {
      const first = huddle.helpers[0];
      return wasTexted && first && huddle.type !== 'emergency' && huddle.type !== 'medical'
        ? `${nameOf(overview, first)} was texted. Nobody has it yet.`
        : 'Nobody has it yet';
    }
    case 'done':
      return `Done${owner ? `, by ${owner}` : ''}`;
    case 'cancelled':
      return 'No longer needed';
  }
}

/** Everything the parent has asked for, until somebody has done it. */
export function Needs({ overview, now, me }: { overview: Overview; now: Date; me: DashboardContact | null }) {
  const [error, setError] = useState<string | null>(null);
  const { huddles, parent } = overview;

  const act = (id: string, action: 'take' | 'done'): void => {
    setError(null);
    huddleAction(me?.id ?? '', id, action).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    });
  };

  return (
    <section className="panel needs">
      <header>
        <h2>What {parent.address} needs</h2>
        {huddles.length > 0 && !me && <span className="hint">Choose your name in the menu to take something on.</span>}
      </header>
      {error && (
        <p className="note note-alert" role="alert">
          {error}
        </p>
      )}
      {huddles.length === 0 && (
        <p className="empty">Nothing right now. When {parent.address} asks for medicine, a ride or anything else, it stays here until it is done.</p>
      )}
      <ul>
        <AnimatePresence initial={false}>
          {huddles.map((huddle) => {
            const isBusy = huddle.status === 'finding' || huddle.status === 'connected';
            const isDone = huddle.status === 'done';
            return (
              <motion.li
                key={huddle.id}
                layout="position"
                data-urgency={huddle.urgency}
                data-done={isDone || undefined}
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
              >
                <span className="need-urgency">{isDone ? 'Done' : URGENCY[huddle.urgency]}</span>
                <div className="need-what">
                  <strong>
                    {TITLES[huddle.type]}
                    {huddle.item && `: ${huddle.item}`}
                  </strong>
                  <p>{huddle.summary}</p>
                  <p className="need-status">
                    {statusOf(huddle, overview)}
                    <span>
                      {huddle.due && `${huddle.due}, `}asked {timeAgo(huddle.createdAt, now)}
                    </span>
                  </p>
                </div>
                {!isDone && !isBusy && (
                  <div className="need-actions">
                    {huddle.owner !== me?.id && (
                      <button
                        type="button"
                        className="button"
                        disabled={!me}
                        onClick={() => {
                          act(huddle.id, 'take');
                        }}
                      >
                        I'll do it
                      </button>
                    )}
                    <button
                      type="button"
                      className="button"
                      disabled={!me}
                      onClick={() => {
                        act(huddle.id, 'done');
                      }}
                    >
                      Mark done
                    </button>
                  </div>
                )}
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>
    </section>
  );
}
