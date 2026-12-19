import { ArrowDown, Plus, X } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { messageOf } from '../lib/api';
import { Avatar } from '../ui/bits';
import { Alert, Choice, Field, ZoneField } from '../ui/fields';
import { DAYS, HERE, WEEK } from './data';
import type { Details, Hours, MemberView, SpaceView } from './data';

/** Runs one action at a time, and keeps its error to show. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = (work: () => Promise<unknown>, then?: () => void) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    work()
      .then(() => {
        then?.();
      })
      .catch((err: unknown) => {
        setError(messageOf(err));
      })
      .finally(() => {
        setBusy(false);
      });
  };
  return { busy, error, run, setError };
}

export function DayPicker({ value, onChange }: { value: number[]; onChange: (days: number[]) => void }) {
  return (
    <div className="day-picker" role="group" aria-label="Days">
      {WEEK.map((d) => (
        <button
          key={d}
          type="button"
          aria-pressed={value.includes(d)}
          className={value.includes(d) ? 'on' : ''}
          onClick={() => {
            onChange(value.includes(d) ? value.filter((x) => x !== d) : [...value, d]);
          }}
        >
          {DAYS[d]}
        </button>
      ))}
    </div>
  );
}

export function TimeInput({ label, value, onChange }: { label: string; value: string; onChange: (time: string) => void }) {
  return (
    <label className="time-input">
      <span>{label}</span>
      <input
        type="time"
        value={value}
        onChange={(e) => {
          if (e.target.value) onChange(e.target.value);
        }}
      />
    </label>
  );
}

const COMMON_SKILLS = ['driving', 'shopping', 'cooking', 'childcare', 'pets', 'repairs', 'computers', 'has a spare key'];

function Skills({ value, onChange }: { value: string[]; onChange: (skills: string[]) => void }) {
  const [text, setText] = useState('');
  const add = (skill: string) => {
    const clean = skill.trim().slice(0, 40);
    if (clean && !value.some((s) => s.toLowerCase() === clean.toLowerCase())) onChange([...value, clean]);
    setText('');
  };
  return (
    <div className="field">
      <span className="field-label">Can help with</span>
      {value.length > 0 && (
        <div className="pills">
          {value.map((s) => (
            <button
              key={s}
              type="button"
              className="pill on"
              aria-label={`Remove ${s}`}
              onClick={() => {
                onChange(value.filter((x) => x !== s));
              }}
            >
              {s} <X size={12} />
            </button>
          ))}
        </div>
      )}
      <input
        value={text}
        placeholder="Type a skill and press Enter"
        aria-label="Add a skill"
        onChange={(e) => {
          setText(e.target.value);
        }}
        onBlur={() => {
          add(text);
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          add(text);
        }}
      />
      <div className="pills">
        {COMMON_SKILLS.filter((s) => !value.includes(s)).map((s) => (
          <button
            key={s}
            type="button"
            className="pill"
            onClick={() => {
              add(s);
            }}
          >
            <Plus size={12} /> {s}
          </button>
        ))}
      </div>
    </div>
  );
}

function HoursField({ value, onChange }: { value: Hours | null; onChange: (hours: Hours | null) => void }) {
  return (
    <div className="stack-small">
      <Choice
        label="When can Huddle ask?"
        value={value ? 'some' : 'any'}
        options={[
          ['any', 'Any time'],
          ['some', 'Only these hours'],
        ]}
        onChange={(v) => {
          onChange(v === 'any' ? null : { days: [1, 2, 3, 4, 5, 6, 0], from: '09:00', to: '21:00' });
        }}
      />
      {value && (
        <>
          <DayPicker
            value={value.days}
            onChange={(days) => {
              onChange({ ...value, days });
            }}
          />
          <div className="row">
            <TimeInput
              label="From"
              value={value.from}
              onChange={(from) => {
                onChange({ ...value, from });
              }}
            />
            <TimeInput
              label="To"
              value={value.to}
              onChange={(to) => {
                onChange({ ...value, to });
              }}
            />
          </div>
        </>
      )}
    </div>
  );
}

export const emptyDetails = (): Details => ({ name: '', phone: '', relation: '', skills: [], hours: null, timeZone: HERE, allowCalls: false });

export const detailsOf = (member: Pick<MemberView, 'name' | 'relation' | 'skills' | 'hours' | 'timeZone' | 'allowCalls'>): Details => ({
  name: member.name,
  phone: '',
  relation: member.relation,
  skills: member.skills,
  hours: member.hours,
  timeZone: member.timeZone,
  allowCalls: member.allowCalls,
});

interface DetailsFormProps {
  start: Details;
  /** The last digits of the saved number. Leaving the field empty keeps it. */
  phoneEnd?: string | null;
  /** Whose form it is changes the words. */
  self?: boolean;
  submit: string;
  busy: boolean;
  error: string | null;
  onSubmit: (details: Details) => void;
  children?: ReactNode;
}

export function DetailsForm({ start, phoneEnd, self, submit, busy, error, onSubmit, children }: DetailsFormProps) {
  const [details, setDetails] = useState(start);
  const set = (patch: Partial<Details>) => {
    setDetails((d) => ({ ...d, ...patch }));
  };
  return (
    <form
      className="details-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(details);
      }}
    >
      <Field
        label="Name"
        value={details.name}
        placeholder="Bob"
        autoFocus={!self}
        onChange={(name) => {
          set({ name });
        }}
      />
      <Field
        label="Phone number"
        type="tel"
        value={details.phone}
        placeholder={phoneEnd ? `Saved, ends in ${phoneEnd}` : '+1 415 555 0123'}
        hint={phoneEnd ? 'Leave empty to keep the saved number.' : 'With the country code. Without a number they can only use this page.'}
        onChange={(phone) => {
          set({ phone });
        }}
      />
      <Field
        label={self ? 'Who you are to them' : 'Relationship or role'}
        value={details.relation}
        placeholder="Neighbour"
        onChange={(relation) => {
          set({ relation });
        }}
      />
      <Skills
        value={details.skills}
        onChange={(skills) => {
          set({ skills });
        }}
      />
      <HoursField
        value={details.hours}
        onChange={(hours) => {
          set({ hours });
        }}
      />
      <ZoneField
        value={details.timeZone}
        onChange={(timeZone) => {
          set({ timeZone });
        }}
      />
      <label className="check">
        <input
          type="checkbox"
          checked={details.allowCalls}
          onChange={(e) => {
            set({ allowCalls: e.target.checked });
          }}
        />
        <span>
          <strong>Huddle may call</strong>
          <small>{self ? 'You say yes or no on the phone.' : 'They say yes or no on the phone.'} Otherwise Huddle only texts.</small>
        </span>
      </label>
      {children}
      {error && <Alert>{error}</Alert>}
      <button type="submit" className="btn btn-primary" disabled={busy || !details.name.trim()}>
        {busy ? 'One moment…' : submit}
      </button>
    </form>
  );
}

/** Choose who to ask, in order. */
export function PeoplePicker({ view, value, onChange }: { view: SpaceView; value: string[]; onChange: (people: string[]) => void }) {
  const rest = view.members.filter((m) => m.status !== 'declined' && !value.includes(m.id));
  return (
    <div className="field">
      <span className="field-label">Who to ask, in this order</span>
      {value.length > 0 && (
        <ol className="picked">
          {value.map((id, i) => {
            const member = view.members.find((m) => m.id === id);
            if (!member) return null;
            return (
              <li key={id}>
                <Avatar name={member.name} size={26} />
                <span>
                  {member.name} <small>{i === 0 ? 'first' : 'if the ones above can’t'}</small>
                </span>
                {i < value.length - 1 && (
                  <button
                    type="button"
                    className="icon-button small"
                    aria-label={`Ask ${member.name} later`}
                    onClick={() => {
                      const next = [...value];
                      next.splice(i, 2, value[i + 1] ?? id, id);
                      onChange(next);
                    }}
                  >
                    <ArrowDown size={14} />
                  </button>
                )}
                <button
                  type="button"
                  className="icon-button small"
                  aria-label={`Don’t ask ${member.name}`}
                  onClick={() => {
                    onChange(value.filter((x) => x !== id));
                  }}
                >
                  <X size={14} />
                </button>
              </li>
            );
          })}
        </ol>
      )}
      <div className="pills">
        {rest.map((m) => (
          <button
            key={m.id}
            type="button"
            className="pill"
            onClick={() => {
              onChange([...value, m.id]);
            }}
          >
            <Plus size={12} /> {m.id === view.me ? `${m.name} (you)` : m.name}
          </button>
        ))}
      </div>
    </div>
  );
}
