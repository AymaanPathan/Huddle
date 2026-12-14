import { useState } from 'react';
import { names } from '../lib/people';
import { readableTime } from '../lib/time';
import type { ContactInput, DashboardContact, Overview, Skill } from '../lib/types';
import { LanguageField, PhoneField, SaveBar, TextField, ZoneField } from './fields';
import { SKILLS } from './skills';
import { NEW } from './useCircle';
import type { Circle } from './useCircle';

const ORDER = ['first', 'second', 'third', 'fourth', 'fifth'];

/** What the plan in use right now does with this person in an emergency. */
function EmergencyRole({ overview, person }: { overview: Overview; person: DashboardContact }) {
  const { rules, quietHours } = overview.plan.current;
  if (!person.phone) return <p className="note note-alert">Huddle can't call {person.name} until there is a phone number.</p>;

  // With no emergency rule, everyone is called together.
  const ring = rules.find((r) => r.when.trigger === 'emergency')?.do.ring ?? [{ contacts: overview.contacts.map((c) => c.id) }];
  const step = ring.findIndex((group) => group.contacts.includes(person.id));
  if (step === -1) {
    return (
      <p className="note note-warm">
        Huddle doesn't call {person.name} in an emergency. <a href="#/workflows">Change the workflow</a> if it should.
      </p>
    );
  }
  const together = (ring[step]?.contacts ?? []).filter((id) => id !== person.id);
  const quiet = quietHours.find((q) => q.contact === person.id);
  return (
    <p className="role">
      In an emergency, {person.name} is called {ORDER[step] ?? 'later'}
      {together.length > 0 && `, together with ${names(overview, together)}`}.
      {quiet &&
        ` From ${readableTime(quiet.from)} to ${readableTime(quiet.to)} their time, ${
          quiet.emergencies === 'text_only' ? 'they only get a text.' : 'they get a text, and a call only if nobody else answers.'
        }`}
    </p>
  );
}

/** One person who helps: how to reach them and what they're good for. */
export function PersonForm({ overview, circle, person }: { overview: Overview; circle: Circle; person: DashboardContact | null }) {
  const [isLeaving, setIsLeaving] = useState(false);
  const key = person?.id ?? NEW;
  const saved: ContactInput = {
    name: person?.name ?? '',
    relation: person?.relation ?? '',
    city: person?.city ?? '',
    timeZone: person?.timeZone ?? overview.parent.timeZone,
    language: person?.language ?? 'en',
    skills: person?.skills ?? [],
    phone: '',
  };
  const draft = circle.people[key];
  const details = draft ?? saved;

  const set = (change: Partial<ContactInput>): void => {
    const next = { ...details, ...change };
    circle.editPerson(key, JSON.stringify(next) === JSON.stringify(saved) ? null : next);
  };
  const change =
    (field: 'name' | 'relation' | 'phone' | 'city' | 'timeZone') =>
    (value: string): void => {
      set({ [field]: value });
    };
  const setSkill = (skill: Skill, isOn: boolean): void => {
    const skills = isOn ? [...details.skills, skill] : details.skills.filter((s) => s !== skill);
    // Ticking and unticking again should leave nothing to save.
    const isSame = skills.length === saved.skills.length && skills.every((s) => saved.skills.includes(s));
    set({ skills: isSame ? saved.skills : skills });
  };

  return (
    <form
      className="panel person"
      onSubmit={(e) => {
        e.preventDefault();
        void circle.savePerson(key, details);
      }}
    >
      <header>
        <h2>{person ? person.name : 'Add someone'}</h2>
      </header>
      {person ? (
        <EmergencyRole overview={overview} person={person} />
      ) : (
        <p className="role">
          Family, a neighbour, a driver: anyone {overview.parent.address} can count on.
          {overview.contacts.length === 0 && ' Add yourself too.'} Ask them first, because Huddle will call this number.
        </p>
      )}

      <div className="fields">
        <TextField label="Name" value={details.name} required placeholder="Raju" onChange={change('name')} />
        <TextField label="Who they are" value={details.relation} required placeholder="driver" onChange={change('relation')} />
        <PhoneField saved={person?.phone ?? null} value={details.phone} onChange={change('phone')} />
        <LanguageField
          value={details.language}
          hint="Huddle speaks this when it calls them. Texts are in English."
          onChange={(language) => {
            set({ language });
          }}
        />
        <TextField label="Where they live" value={details.city} required placeholder="Vadodara" onChange={change('city')} />
        <ZoneField value={details.timeZone} onChange={change('timeZone')} />
      </div>

      <fieldset>
        <legend>Helps with</legend>
        <div className="skills">
          {SKILLS.map(({ id, label, icon: Icon }) => (
            <label key={id}>
              <input
                type="checkbox"
                checked={details.skills.includes(id)}
                onChange={(e) => {
                  setSkill(id, e.target.checked);
                }}
              />
              <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
              {label}
            </label>
          ))}
        </div>
      </fieldset>

      {person && !draft && (
        <div className="leave">
          {isLeaving ? (
            <>
              <p>Remove {person.name}? Huddle will stop calling and texting them.</p>
              <button
                type="button"
                className="button button-alert"
                disabled={circle.isSaving}
                onClick={() => {
                  void circle.remove(person.id);
                }}
              >
                Remove {person.name}
              </button>
              <button
                type="button"
                className="button"
                onClick={() => {
                  setIsLeaving(false);
                }}
              >
                Keep
              </button>
            </>
          ) : (
            <button
              type="button"
              className="link"
              onClick={() => {
                setIsLeaving(true);
              }}
            >
              Remove from the circle
            </button>
          )}
        </div>
      )}

      <SaveBar
        label={person ? 'Save' : 'Add to the circle'}
        show={!person || draft !== undefined}
        isSaving={circle.isSaving}
        error={circle.error}
        onDiscard={
          draft
            ? () => {
                circle.editPerson(key, null);
              }
            : null
        }
      />
    </form>
  );
}
