import type { DashboardContact, Overview } from '../lib/types';

interface Props {
  label: string;
  overview: Overview;
  me: DashboardContact | null;
  onChoose: (id: string) => void;
}

/** Huddle needs to know who "me" is when someone writes a workflow. */
export function WhoAmI({ label, overview, me, onChoose }: Props) {
  return (
    <label className="who">
      <span>{label}</span>
      <select
        value={me?.id ?? ''}
        onChange={(e) => {
          onChoose(e.target.value);
        }}
      >
        <option value="" disabled>
          Choose your name
        </option>
        {overview.contacts.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  );
}
