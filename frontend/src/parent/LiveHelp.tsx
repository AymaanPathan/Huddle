import { Check, Moon, Phone, PhoneCall, PhoneOff } from 'lucide-react';
import { motion } from 'motion/react';
import { useNow } from '../lib/time';
import type { LiveIncident, Overview } from '../lib/types';
import { PracticePhone } from './PracticeCall';

/** What is being done right now, person by person. */
export function LiveHelp({ overview, live }: { overview: Overview; live: LiveIncident }) {
  const now = useNow(1000);
  const seconds = Math.max(0, Math.floor((now.getTime() - Date.parse(live.startedAt)) / 1000));
  const story = overview.events.filter((e) => e.incidentId === live.id);
  const involved = live.steps.flat();

  const stateOf = (id: string) => {
    if (live.claimedBy === id) {
      return live.status === 'connected'
        ? { key: 'with', icon: PhoneCall, text: `Talking to ${overview.parent.address}` }
        : { key: 'charge', icon: Check, text: 'Took charge, hearing what happened' };
    }
    if (live.ringing.includes(id)) return { key: 'ringing', icon: Phone, text: 'Phone is ringing' };
    if (live.claimedBy) return { key: 'idle', icon: PhoneOff, text: 'Not needed now' };
    if (story.some((e) => e.type === 'sms' && e.data.contacts?.includes(id))) return { key: 'texted', icon: Moon, text: 'Sent a text' };
    const step = live.steps.findIndex((group) => group.includes(id));
    if (step > live.currentStep) return { key: 'idle', icon: Phone, text: 'Next, if nobody answers' };
    if (step >= 0) return { key: 'idle', icon: PhoneOff, text: "Didn't answer" };
    return { key: 'idle', icon: Moon, text: 'Not being called now' };
  };

  const people = live.kind === 'emergency' ? overview.contacts : overview.contacts.filter((c) => involved.includes(c.id));

  return (
    <motion.section layout className="live" aria-label="Happening now" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
      <p className="live-time">
        <strong>
          {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
        </strong>{' '}
        since {live.kind === 'emergency' ? 'the alert' : 'the request'}
      </p>
      <ul className="live-people">
        {people.map((c) => {
          const { key, icon: Icon, text } = stateOf(c.id);
          return (
            <li key={c.id} data-state={key}>
              <span className="live-icon">
                <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
              </span>
              <strong>{c.name}</strong>
              <span>{text}</span>
              {overview.practice && <PracticePhone contactId={c.id} name={c.name} practice={overview.practice} />}
            </li>
          );
        })}
      </ul>
    </motion.section>
  );
}
