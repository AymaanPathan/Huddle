/** The Huddle mark: a house with one lit window. */
export function Lamp({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path className="lamp-house" d="M5 16.5 16 7l11 9.5V26a1.5 1.5 0 0 1-1.5 1.5h-19A1.5 1.5 0 0 1 5 26z" />
      <rect className="lamp-window" x="12.5" y="17" width="7" height="7" rx="1.4" />
    </svg>
  );
}
