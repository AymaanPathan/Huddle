import { motion } from 'motion/react';
import { ArrowRight, Moon, Phone, Plus, Trash2, UserPlus } from 'lucide-react';
import { useCallback, useState } from 'react';
import type { SyntheticEvent } from 'react';
import { api, messageOf } from '../lib/api';
import { SKILLS } from '../lib/labels';
import { go } from '../lib/route';
import type { CircleDetail, ContactInput, PersonView } from '../lib/types';
import { Avatar, Empty, Sheet } from '../ui/bits';
import { Alert, Choice, Field, Section, ZoneField } from '../ui/fields';

const LANGUAGES = [
  ['en', 'English'],
  ['hi', 'Hindi'],
] as const;

type Editing = { person: PersonView | null } | null;

export function People({ circle, open }: { circle: CircleDetail; open: string | null }) {
  const [editing, setEditing] = useState<Editing>(() => {
    const person = circle.people.find((p) => p.id === open);
    return person ? { person } : null;
  });
  const close = useCallback(() => {
    setEditing(null);
  }, []);
  const add = () => {
    setEditing({ person: null });
  };

  return (
    <div className="stack">
      <div className="step-intro step-intro-row">
        <div>
          <h2>Who helps {circle.parent.address}?</h2>
          <p>Everyone Huddle can call or text. Give each person a job, so Huddle knows who to ask for what.</p>
        </div>
        {circle.people.length > 0 && (
          <button type="button" className="btn btn-primary" onClick={add}>
            <UserPlus size={16} /> Add person
          </button>
        )}
      </div>

      {circle.people.length === 0 ? (
        <Empty icon={<UserPlus size={22} />} title="Nobody here yet" text="Add a son, daughter, neighbour or driver. You need at least one person before making a workflow.">
          <button type="button" className="btn btn-primary" onClick={add}>
            <Plus size={16} /> Add the first person
          </button>
        </Empty>
      ) : (
        <div className="people-grid">
          {circle.people.map((person, i) => (
            <motion.button
              type="button"
              key={person.id}
              className="person-card"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.04 }}
              whileHover={{ y: -2 }}
              onClick={() => {
                setEditing({ person });
              }}
            >
              <div className="person-top">
                <Avatar name={person.name} size={44} />
                <div>
                  <strong>{person.name}</strong>
                  <span>
                    {person.relation} · {person.city}
                  </span>
                </div>
                {person.quietNow && (
                  <span className="chip chip-quiet" title="Quiet hours now">
                    <Moon size={12} /> Quiet
                  </span>
                )}
              </div>
              <p className={person.job ? 'person-job' : 'person-job muted'}>{person.job || 'No job written yet'}</p>
              <div className="chips">
                {SKILLS.filter((s) => person.skills.includes(s.id)).map(({ id, label, icon: Icon }) => (
                  <span key={id} className="chip">
                    <Icon size={12} /> {label}
                  </span>
                ))}
              </div>
              <div className="person-foot">
                <span className={person.phone ? 'meta' : 'meta meta-warn'}>
                  <Phone size={13} /> {person.phone ? `•••• ${person.phone}` : 'No phone, Huddle can’t reach them'}
                </span>
                <span className="meta">{person.language === 'hi' ? 'Hindi' : 'English'}</span>
              </div>
            </motion.button>
          ))}
          <button type="button" className="person-card person-add" onClick={add}>
            <Plus size={20} />
            Add person
          </button>
        </div>
      )}

      {circle.setup.people && (
        <button
          type="button"
          className="next-card next-card-wide"
          onClick={() => {
            go({ page: 'circle', id: circle.id, step: 'workflows', workflow: null });
          }}
        >
          <span>
            <small>Step 3</small>
            Tell Huddle what to do, in plain English
          </span>
          <ArrowRight size={18} />
        </button>
      )}

      <Sheet open={editing !== null} title={editing?.person ? editing.person.name : 'Add a person'} onClose={close}>
        {editing && <PersonForm key={editing.person?.id ?? 'new'} circle={circle} person={editing.person} onDone={close} />}
      </Sheet>
    </div>
  );
}

function blank(circle: CircleDetail): ContactInput {
  return { name: '', relation: '', city: circle.parent.city, timeZone: circle.parent.timeZone, phone: '', language: 'en', skills: [], job: '' };
}

function PersonForm({ circle, person, onDone }: { circle: CircleDetail; person: PersonView | null; onDone: () => void }) {
  const [form, setForm] = useState<ContactInput>(() => {
    if (!person) return blank(circle);
    const { name, relation, city, timeZone, language, skills, job } = person;
    return { name, relation, city, timeZone, language, skills, job, phone: '' };
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = <K extends keyof ContactInput>(key: K) => (value: ContactInput[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
  };

  const run = (work: Promise<unknown>) => {
    setBusy(true);
    setError(null);
    work
      .then(onDone)
      .catch((err: unknown) => {
        setError(messageOf(err));
        setBusy(false);
      });
  };

  const submit = (e: SyntheticEvent) => {
    e.preventDefault();
    run(person ? api.savePerson(circle.id, person.id, form) : api.addPerson(circle.id, form));
  };

  const remove = () => {
    if (!person || !confirm(`Remove ${person.name} from the circle?`)) return;
    run(api.removePerson(circle.id, person.id));
  };

  return (
    <form className="sheet-body" onSubmit={submit}>
      <Section title="Identity">
        <Field label="Name" value={form.name} onChange={set('name')} placeholder="Priya" autoFocus={!person} />
        <Field label="Who they are" value={form.relation} onChange={set('relation')} placeholder="Daughter, neighbour, driver…" />
        <Field
          label="Phone"
          type="tel"
          value={form.phone}
          onChange={set('phone')}
          placeholder={person?.phone ? `Saved · ends in ${person.phone}` : '+91 98765 43210'}
          hint={person?.phone ? 'Leave empty to keep it.' : 'With country code. Huddle calls and texts this.'}
        />
        <Choice label="Language" value={form.language} options={LANGUAGES} onChange={set('language')} hint="For calls and texts to them." />
        <Field label="City" value={form.city} onChange={set('city')} placeholder="Bengaluru" />
        <ZoneField value={form.timeZone} onChange={set('timeZone')} />
      </Section>

      <Section title="Their job" text="What they do for this circle. Huddle reads this when deciding who to ask.">
        <Field
          label="In your words"
          value={form.job}
          onChange={set('job')}
          placeholder="Lives next door. Has the spare key. Can reach in 5 minutes."
          multiline
          wide
        />
        <div className="field field-wide">
          <span className="field-label">Good for</span>
          <div className="skill-picker">
            {SKILLS.map(({ id, label, icon: Icon }) => {
              const on = form.skills.includes(id);
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={on}
                  className={on ? 'skill on' : 'skill'}
                  onClick={() => {
                    set('skills')(on ? form.skills.filter((s) => s !== id) : [...form.skills, id]);
                  }}
                >
                  <Icon size={15} /> {label}
                </button>
              );
            })}
          </div>
        </div>
      </Section>

      {error && <Alert>{error}</Alert>}

      <footer className="sheet-foot">
        {person && (
          <button type="button" className="btn btn-danger-ghost" disabled={busy} onClick={remove}>
            <Trash2 size={15} /> Remove
          </button>
        )}
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? 'Saving…' : person ? 'Save' : 'Add to circle'}
        </button>
      </footer>
    </form>
  );
}
