import { Plus, X } from 'lucide-react';
import type { Overview, ParentInput } from '../lib/types';
import { LanguageField, PhoneField, SaveBar, TextField, ZoneField } from './fields';
import { NEW } from './useCircle';
import type { Circle } from './useCircle';

/** Everything Huddle knows about the parent, so they never have to explain it. */
export function ParentForm({ overview, circle }: { overview: Overview; circle: Circle }) {
  const saved: ParentInput = { ...overview.parent, phone: '' };
  const isNew = !saved.name;
  const details = circle.parent ?? saved;
  const who = details.address || 'your parent';

  const set = (change: Partial<ParentInput>): void => {
    const next = { ...details, ...change };
    circle.editParent(JSON.stringify(next) === JSON.stringify(saved) ? null : next);
  };
  const change =
    (field: 'name' | 'address' | 'phone' | 'city' | 'timeZone' | 'home' | 'spareKey' | 'pharmacy' | 'payment') =>
    (value: string): void => {
      set({ [field]: value });
    };
  const setMedicine = (index: number, part: Partial<ParentInput['medicines'][number]>): void => {
    set({ medicines: details.medicines.map((m, i) => (i === index ? { ...m, ...part } : m)) });
  };

  return (
    <form
      className="panel person"
      onSubmit={(e) => {
        e.preventDefault();
        void circle.saveParent(details).then((ok) => {
          if (ok && isNew) circle.select(NEW);
        });
      }}
    >
      <header>
        <h2>{isNew ? 'Your parent' : saved.name}</h2>
      </header>

      <div className="fields">
        <TextField label="Full name" value={details.name} required placeholder="Ramesh Patel" onChange={change('name')} />
        <TextField
          label="Huddle calls them"
          value={details.address}
          required
          placeholder="Ramesh-ji"
          hint="Said out loud on calls."
          onChange={change('address')}
        />
        <PhoneField saved={overview.parent.phone} value={details.phone} onChange={change('phone')} />
        <LanguageField
          value={details.language}
          hint="Calls start in this language."
          onChange={(language) => {
            set({ language });
          }}
        />
        <TextField label="City" value={details.city} required placeholder="Vadodara" onChange={change('city')} />
        <ZoneField value={details.timeZone} onChange={change('timeZone')} />
      </div>

      <fieldset>
        <legend>Getting to {who}</legend>
        <div className="fields">
          <TextField
            wide
            label="Home address"
            value={details.home}
            placeholder="Flat 302, Shanti Apartments, Alkapuri"
            onChange={change('home')}
          />
          <TextField
            wide
            label="Spare key"
            value={details.spareKey}
            placeholder="With the watchman"
            hint={`Only told to whoever takes charge, if ${who} can't be reached.`}
            onChange={change('spareKey')}
          />
        </div>
      </fieldset>

      <fieldset>
        <legend>Medicines</legend>
        <p className="hint">So “BP ki dawai” is enough, and Huddle knows which one.</p>
        {details.medicines.length > 0 && (
          <ul className="medicines">
            {details.medicines.map((medicine, i) => (
              // Rows have no id of their own, and every value comes from the draft.
              <li key={i}>
                <input
                  aria-label="Medicine name"
                  value={medicine.name}
                  placeholder="Telma 40"
                  required
                  onChange={(e) => {
                    setMedicine(i, { name: e.target.value });
                  }}
                />
                <span>for</span>
                <input
                  aria-label="What it is for"
                  value={medicine.usedFor}
                  placeholder="BP"
                  onChange={(e) => {
                    setMedicine(i, { usedFor: e.target.value });
                  }}
                />
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Remove ${medicine.name || 'this medicine'}`}
                  onClick={() => {
                    set({ medicines: details.medicines.filter((_, at) => at !== i) });
                  }}
                >
                  <X size={16} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <button
          type="button"
          className="button add"
          onClick={() => {
            set({ medicines: [...details.medicines, { name: '', usedFor: '' }] });
          }}
        >
          <Plus size={16} aria-hidden="true" /> Add a medicine
        </button>
      </fieldset>

      <fieldset>
        <legend>Pickups</legend>
        <p className="hint">Sent to whoever is asked to bring a medicine.</p>
        <div className="fields">
          <TextField label="Usual pharmacy" value={details.pharmacy} placeholder="Apollo Pharmacy, Alkapuri" onChange={change('pharmacy')} />
          <TextField label="Who pays" value={details.payment} placeholder="Raju pays, Rahul pays him back" onChange={change('payment')} />
        </div>
      </fieldset>

      <SaveBar
        label={isNew ? 'Save and add helpers' : 'Save'}
        show={isNew || circle.parent !== null}
        isSaving={circle.isSaving}
        error={circle.error}
        onDiscard={
          circle.parent
            ? () => {
                circle.editParent(null);
              }
            : null
        }
      />
    </form>
  );
}
