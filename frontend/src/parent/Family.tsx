import { clock } from '../lib/time';
import type { DashboardContact, Overview } from '../lib/types';

function reach(contact: DashboardContact): { state: string; text: string } {
  if (!contact.phone) return { state: 'missing', text: 'No phone number saved' };
  if (contact.quietNow === 'text_only') return { state: 'asleep', text: 'Night there: text only' };
  if (contact.quietNow === 'call_last') return { state: 'asleep', text: 'Night there: called last' };
  return { state: 'ready', text: 'Can be called' };
}

/** Who can be reached right now. */
export function Family({ overview, now }: { overview: Overview; now: Date }) {
  return (
    <section className="panel family">
      <header>
        <h2>Who can help now</h2>
      </header>
      <ul>
        {overview.contacts.map((c) => {
          const { state, text } = reach(c);
          return (
            <li key={c.id}>
              <div>
                <strong>{c.name}</strong>
                <span>
                  {c.relation}, {c.city}
                </span>
              </div>
              <div className="reach" data-state={state}>
                <strong>{clock(now, c.timeZone)}</strong>
                <span>{text}</span>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
