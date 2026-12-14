interface TextProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  placeholder?: string;
  type?: 'text' | 'tel';
  required?: boolean;
  wide?: boolean;
}

export function TextField({ label, value, onChange, hint, placeholder, type = 'text', required = false, wide = false }: TextProps) {
  return (
    <label className="field" data-wide={wide || undefined}>
      <span>{label}</span>
      <input
        type={type}
        value={value}
        placeholder={placeholder}
        required={required}
        autoComplete="off"
        onChange={(e) => {
          onChange(e.target.value);
        }}
      />
      {hint && <small>{hint}</small>}
    </label>
  );
}

/** The page only ever gets the last digits. Blank means "keep that number". */
export function PhoneField({ saved, value, onChange }: { saved: string | null; value: string; onChange: (value: string) => void }) {
  return (
    <TextField
      label="Phone"
      type="tel"
      value={value}
      onChange={onChange}
      placeholder={saved ? `Saved, ends in ${saved}` : '+91 98765 43210'}
      hint={saved ? 'Type a new number only to change it.' : 'With the country code.'}
    />
  );
}

type Language = 'hi' | 'en';

export function LanguageField({ value, onChange, hint }: { value: Language; onChange: (value: Language) => void; hint: string }) {
  return (
    <label className="field">
      <span>Speaks</span>
      <select
        value={value}
        onChange={(e) => {
          onChange(e.target.value === 'hi' ? 'hi' : 'en');
        }}
      >
        <option value="hi">Hindi</option>
        <option value="en">English</option>
      </select>
      <small>{hint}</small>
    </label>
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

export function ZoneField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const isListed = common.has(value) || OTHER_ZONES.includes(value);
  return (
    <label className="field">
      <span>Time zone</span>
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
      <small>So Huddle knows when it's night there.</small>
    </label>
  );
}

interface SaveBarProps {
  label: string;
  show: boolean;
  isSaving: boolean;
  error: string | null;
  onDiscard: (() => void) | null;
}

export function SaveBar({ label, show, isSaving, error, onDiscard }: SaveBarProps) {
  if (!show && !error) return null;
  return (
    <div className="save-bar">
      {error && (
        <p className="note note-alert" role="alert">
          {error}
        </p>
      )}
      {show && (
        <div>
          <button type="submit" className="button button-main" disabled={isSaving}>
            {isSaving ? 'Saving…' : label}
          </button>
          {onDiscard && (
            <button type="button" className="button" disabled={isSaving} onClick={onDiscard}>
              Discard
            </button>
          )}
        </div>
      )}
    </div>
  );
}
