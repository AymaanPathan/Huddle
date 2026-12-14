import { motion } from 'motion/react';
import { useMemo } from 'react';
import { clock, dayName } from '../lib/time';
import type { Need, Overview, TimelineEvent } from '../lib/types';

/** One line on the timeline, or an incident with all its steps. */
interface Entry {
  id: number;
  at: string;
  title: string;
  tone: 'alert' | 'warm' | 'calm' | 'plain';
  incidentId: string | null;
  steps: TimelineEvent[];
}

const NEEDS = new Set<string>(['medicine', 'ride', 'bill', 'doctor_visit', 'errand', 'lonely'] satisfies Need[]);

function toEntries(events: TimelineEvent[]): Entry[] {
  const incidents = new Map<string, Entry>();
  const entries: Entry[] = [];
  for (const event of events.toReversed()) {
    const { id, at, incidentId } = event;
    if (incidentId) {
      const isEmergency = event.type === 'emergency';
      // These say what it is about, so they become the title.
      const isOpening = isEmergency || event.type === 'need';
      let entry = incidents.get(incidentId);
      if (!entry) {
        entry = {
          id,
          at,
          incidentId,
          title: isOpening ? event.text : 'Connecting to the family',
          tone: isEmergency ? 'alert' : 'warm',
          steps: [],
        };
        incidents.set(incidentId, entry);
        entries.push(entry);
      }
      if (!isOpening || event.id !== entry.id) entry.steps.push(event);
      continue;
    }
    if (event.type === 'situation') {
      // An emergency or a need has its own entry, so its report would say the same thing twice.
      if (event.data.category?.startsWith('emergency') || NEEDS.has(event.data.category ?? '')) continue;
      entries.push({ id, at, incidentId, title: event.data.summary ?? event.text, tone: 'calm', steps: [] });
      continue;
    }
    entries.push({ id, at, incidentId, title: event.text, tone: event.type === 'problem' ? 'alert' : 'plain', steps: [] });
  }
  return entries.reverse();
}

export function Timeline({ overview, now }: { overview: Overview; now: Date }) {
  const { events, parent, live } = overview;
  const zone = parent.timeZone;
  const entries = useMemo(() => toEntries(events), [events]);
  const newestIncident = entries.find((e) => e.incidentId)?.incidentId;

  return (
    <section className="panel timeline">
      <header>
        <h2>What happened</h2>
        <span className="hint">{parent.city} time</span>
      </header>
      {entries.length === 0 && (
        <p className="empty">Every call, answer and text will be listed here with its time. Nothing has happened yet.</p>
      )}
      <ol>
        {entries.map((entry, i) => {
          const day = dayName(entry.at, zone, now);
          const previous = entries[i - 1];
          return (
            <motion.li key={entry.id} layout="position" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
              {(!previous || dayName(previous.at, zone, now) !== day) && <h3>{day}</h3>}
              <div className="entry" data-tone={entry.tone}>
                <time dateTime={entry.at}>{clock(entry.at, zone)}</time>
                {entry.steps.length === 0 ? (
                  <p>{entry.title}</p>
                ) : (
                  <details open={entry.incidentId === live?.id || entry.incidentId === newestIncident}>
                    <summary>{entry.title}</summary>
                    <ol className="steps">
                      {entry.steps.map((step) => (
                        <li key={step.id} data-type={step.type}>
                          <time dateTime={step.at}>{clock(step.at, zone, true)}</time>
                          <span>{step.text}</span>
                        </li>
                      ))}
                    </ol>
                  </details>
                )}
              </div>
            </motion.li>
          );
        })}
      </ol>
    </section>
  );
}
