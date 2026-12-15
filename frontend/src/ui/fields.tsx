import type { ReactNode } from 'react';

interface FieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  placeholder?: string;
  type?: 'text' | 'tel';
  multiline?: boolean;
  autoFocus?: boolean;
  wide?: boolean;
}

export function Field({ label, value, onChange, hint, placeholder, type = 'text', multiline, autoFocus, wide }: FieldProps) {
  return (
    <label className={wide ? 'field field-wide' : 'field'}>
      <span className="field-label">{label}</span>
      {multiline ? (
        <textarea
          value={value}
          rows={3}
          placeholder={placeholder}
          onChange={(e) => {
            onChange(e.target.value);
          }}
        />
      ) : (
        <input
          type={type}
          value={value}
          placeholder={placeholder}
          autoFocus={autoFocus}
          onChange={(e) => {
            onChange(e.target.value);
          }}
        />
      )}
      {hint && <small>{hint}</small>}
    </label>
  );
}

interface ChoiceProps<T extends string> {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
  hint?: string;
}

export function Choice<T extends string>({ label, value, options, onChange, hint }: ChoiceProps<T>) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="segmented" role="radiogroup" aria-label={label}>
        {options.map(([id, text]) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={value === id}
            className={value === id ? 'on' : ''}
            onClick={() => {
              onChange(id);
            }}
          >
            {text}
          </button>
        ))}
      </div>
      {hint && <small>{hint}</small>}
    </div>
  );
}

const COMMON_ZONES = [
  ['Asia/Kolkata', 'India'],
  ['America/Los_Angeles', 'US West (California)'],
  ['America/Denver', 'US Mountain (Denver)'],
  ['America/Chicago', 'US Central (Chicago, Texas)'],
  ['America/New_York', 'US East (New York)'],
  ['America/Toronto', 'Canada East (Toronto)'],
  ['Europe/London', 'UK'],
  ['Asia/Dubai', 'UAE'],
  ['Asia/Singapore', 'Singapore'],
  ['Australia/Sydney', 'Australia East (Sydney)'],
] as const;
const common = new Set<string>(COMMON_ZONES.map(([zone]) => zone));
// Browsers still list India under its old name.
const OTHER_ZONES = Intl.supportedValuesOf('timeZone').filter((zone) => !common.has(zone) && zone !== 'Asia/Calcutta');

export function ZoneField({ value, onChange, hint }: { value: string; onChange: (value: string) => void; hint?: string }) {
  const isListed = common.has(value) || OTHER_ZONES.includes(value);
  return (
    <label className="field">
      <span className="field-label">Time zone</span>
      <select
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
        }}
      >
        {!isListed && <option value={value}>{value}</option>}
        <optgroup label="Common">
          {COMMON_ZONES.map(([zone, label]) => (
            <option key={zone} value={zone}>
              {label}
            </option>
          ))}
        </optgroup>
        <optgroup label="All">
          {OTHER_ZONES.map((zone) => (
            <option key={zone} value={zone}>
              {zone.replaceAll('_', ' ')}
            </option>
          ))}
        </optgroup>
      </select>
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function Section({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return (
    <section className="form-section">
      <header>
        <h3>{title}</h3>
        {text && <p>{text}</p>}
      </header>
      <div className="form-grid">{children}</div>
    </section>
  );
}

export function Alert({ children, tone = 'danger' }: { children: ReactNode; tone?: 'danger' | 'warn' }) {
  return (
    <p className={`alert alert-${tone}`} role="alert">
      {children}
    </p>
  );
}
