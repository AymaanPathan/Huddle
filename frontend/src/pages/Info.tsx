import { ArrowRight, Phone, Plus, X } from 'lucide-react';
import { useState } from 'react';
import type { SyntheticEvent } from 'react';
import { api, messageOf } from '../lib/api';
import { go } from '../lib/route';
import type { CircleDetail, ParentInput } from '../lib/types';
import { Alert, Choice, Field, Section, ZoneField } from '../ui/fields';

const LANGUAGES = [
  ['hi', 'Hindi'],
  ['en', 'English'],
] as const;

function formOf(circle: CircleDetail): ParentInput {
  return { ...circle.parent, phone: '' };
}

export function Info({ circle, onSaved }: { circle: CircleDetail; onSaved: () => void }) {
  const [form, setForm] = useState<ParentInput>(() => formOf(circle));
  const [saved, setSaved] = useState(() => JSON.stringify(formOf(circle)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isNew = !circle.parent.name;
  const dirty = JSON.stringify(form) !== saved;

  const set = <K extends keyof ParentInput>(key: K) => (value: ParentInput[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
  };

  const submit = (e: SyntheticEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const clean = { ...form, medicines: form.medicines.filter((m) => m.name.trim() || m.usedFor.trim()) };
    api
      .saveParent(circle.id, clean)
      .then(() => {
        const next = { ...clean, phone: '' };
        setForm(next);
        setSaved(JSON.stringify(next));
        onSaved();
        if (isNew) go({ page: 'circle', id: circle.id, step: 'people', workflow: null });
      })
      .catch((err: unknown) => {
        setError(messageOf(err));
      })
      .finally(() => {
        setBusy(false);
      });
  };

  const medicines = form.medicines;
  const setMedicine = (i: number, key: 'name' | 'usedFor', value: string) => {
    set('medicines')(medicines.map((m, j) => (j === i ? { ...m, [key]: value } : m)));
  };

  return (
    <div className="split">
      <form className="stack" onSubmit={submit}>
        <div className="step-intro">
          <h2>Who is this circle for?</h2>
          <p>Huddle uses these details on every call: to greet them, to tell helpers where to go, and what to buy.</p>
        </div>

        <Section title="Who they are">
          <Field label="Full name" value={form.name} onChange={set('name')} placeholder="Ramesh Sharma" autoFocus={isNew} />
          <Field label="What Huddle calls them" value={form.address} onChange={set('address')} placeholder="Ramesh-ji" hint="Spoken on every call." />
          <Field
            label="Their phone"
            type="tel"
            value={form.phone}
            onChange={set('phone')}
            placeholder={circle.parent.phone ? `Saved · ends in ${circle.parent.phone}` : '+91 98765 43210'}
            hint={circle.parent.phone ? 'Leave empty to keep it.' : 'Huddle knows them by this number.'}
          />
          <Choice label="Language on calls" value={form.language} options={LANGUAGES} onChange={set('language')} />
        </Section>

        <Section title="Where they live">
          <Field label="City" value={form.city} onChange={set('city')} placeholder="Pune" />
          <ZoneField value={form.timeZone} onChange={set('timeZone')} hint="So Huddle knows when it's night there." />
          <Field label="Home address" value={form.home} onChange={set('home')} placeholder="Flat 4B, Shanti Apartments, Kothrud" multiline wide />
          <Field label="Spare key" value={form.spareKey} onChange={set('spareKey')} placeholder="With Mehta-ji next door" wide />
        </Section>

        <Section title="Medicines" text="So the person who goes to the pharmacy buys the right one.">
          <div className="medicines field-wide">
            {medicines.map((m, i) => (
              <div className="medicine" key={i}>
                <input
                  value={m.name}
                  placeholder="Telma 40"
                  aria-label="Medicine"
                  onChange={(e) => {
                    setMedicine(i, 'name', e.target.value);
                  }}
                />
                <input
                  value={m.usedFor}
                  placeholder="Blood pressure"
                  aria-label="Used for"
                  onChange={(e) => {
                    setMedicine(i, 'usedFor', e.target.value);
                  }}
                />
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Remove ${m.name || 'medicine'}`}
                  onClick={() => {
                    set('medicines')(medicines.filter((_, j) => j !== i));
                  }}
                >
                  <X size={16} />
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn btn-ghost btn-small"
              onClick={() => {
                set('medicines')([...medicines, { name: '', usedFor: '' }]);
              }}
            >
              <Plus size={15} /> Add medicine
            </button>
          </div>
          <Field label="Pharmacy" value={form.pharmacy} onChange={set('pharmacy')} placeholder="Apollo Pharmacy, Paud Road" />
          <Field label="Who pays, and how" value={form.payment} onChange={set('payment')} placeholder="Priya pays by UPI" />
        </Section>

        <div className={dirty || error ? 'save-bar show' : 'save-bar'}>
          {error && <Alert>{error}</Alert>}
          <span className="save-bar-text">{isNew ? 'Save to go to step 2' : 'You have changes'}</span>
          <button type="submit" className="btn btn-primary" disabled={busy || !dirty}>
            {busy ? 'Saving…' : isNew ? 'Save and continue' : 'Save changes'}
          </button>
        </div>
      </form>

      <aside className="aside">
        <div className="number-card">
          <p className="eyebrow">
            <Phone size={13} /> The Huddle number
          </p>
          <p className="number">{circle.huddleNumber || 'Not set'}</p>
          <p>
            {circle.parent.address || 'They'} give{circle.parent.address ? 's' : ''} this number a missed call. Huddle calls back,
            listens, and gets the right person.
          </p>
        </div>
        {circle.setup.info && (
          <button
            type="button"
            className="next-card"
            onClick={() => {
              go({ page: 'circle', id: circle.id, step: 'people', workflow: null });
            }}
          >
            <span>
              <small>Step 2</small>
              Add the people who help
            </span>
            <ArrowRight size={18} />
          </button>
        )}
      </aside>
    </div>
  );
}
