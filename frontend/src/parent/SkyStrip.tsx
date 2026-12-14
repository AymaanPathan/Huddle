import type { CSSProperties } from 'react';
import { clock, dayKey, hourOfDay, readableTime } from '../lib/time';
import type { Overview, TimelineEvent } from '../lib/types';
import { hoursAhead, skyGradient } from './sky';

const at = (hour: number): CSSProperties => ({ left: `${(hour / 24) * 100}%` });

/** The same moment for everyone: the parent's day from midnight to midnight, and each person's sky along it. */
export function SkyStrip({ overview, now }: { overview: Overview; now: Date }) {
  const { parent, contacts, events, plan } = overview;
  const zone = parent.timeZone;
  const today = dayKey(now, zone);
  const marks = events.filter((e) => isMark(e) && dayKey(e.at, zone) === today);
  const planned = plan.current.rules.filter((r) => r.when.trigger === 'check_in' || r.when.trigger === 'medicine_reminder');
  // People in the same time zone share one sky.
  const zones = [...new Set(contacts.map((c) => c.timeZone))].map((timeZone) => ({
    timeZone,
    people: contacts.filter((c) => c.timeZone === timeZone).map((c) => c.name),
  }));

  return (
    <section className="sky" aria-label="Time of day for everyone">
      <div className="sky-rows">
        <div className="sky-row sky-row-parent">
          <div className="sky-who">
            <strong>{parent.address}</strong>
            <span>{clock(now, zone)}</span>
          </div>
          <div className="sky-band" style={{ backgroundImage: skyGradient(0) }}>
            {planned.flatMap((rule) =>
              rule.when.times.map((time) => {
                const [h = 0, m = 0] = time.split(':').map(Number);
                const label = rule.when.trigger === 'check_in' ? 'Check-in' : `${rule.do.say ?? 'Medicine'} reminder`;
                const note = plan.timedRulesRun ? '' : ' (saved, not running yet)';
                return (
                  <span key={label + time} className="sky-plan" style={at(h + m / 60)} title={`${label}, ${readableTime(time)}${note}`} />
                );
              }),
            )}
            {marks.map((e) => (
              <span
                key={e.id}
                className="sky-mark"
                data-type={e.type === 'emergency' ? 'alert' : 'calm'}
                style={at(hourOfDay(e.at, zone))}
                title={`${clock(e.at, zone)}: ${e.type === 'emergency' ? e.text : 'Spoke with Huddle'}`}
              />
            ))}
          </div>
        </div>
        {zones.map(({ timeZone, people }) => (
          <div className="sky-row" key={timeZone}>
            <div className="sky-who">
              <strong>{new Intl.ListFormat('en-GB').format(people)}</strong>
              <span>{clock(now, timeZone)}</span>
            </div>
            <div className="sky-band" style={{ backgroundImage: skyGradient(hoursAhead(timeZone, zone, now)) }} />
          </div>
        ))}
        <div className="sky-now-track" aria-hidden="true">
          <span className="sky-now" style={at(hourOfDay(now, zone))} />
        </div>
      </div>
      <div className="sky-hours" aria-hidden="true">
        {['00:00', '06:00', '12:00', '18:00'].map((time, i) => (
          <span key={time} style={at(i * 6)}>
            {readableTime(time).replace(':00', '')}
          </span>
        ))}
        <span className="sky-legend">
          {marks.length > 0 && <i className="key-mark">spoke with Huddle</i>}
          {planned.length > 0 && <i className="key-plan">planned call{plan.timedRulesRun ? '' : ', not running yet'}</i>}
        </span>
      </div>
    </section>
  );
}

/** One mark per conversation or emergency, not for every small step. */
function isMark(event: TimelineEvent): boolean {
  return event.type === 'emergency' || (event.type === 'situation' && !event.data.category?.startsWith('emergency'));
}
