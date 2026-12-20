import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { useEffect } from 'react';
import type { ReactNode } from 'react';

const HUES = [18, 32, 150, 190, 220, 265, 320, 350];

/** The same colour for a person everywhere: avatar, house, character. */
export function hueOf(name: string): number {
  return HUES[Array.from({ length: name.length }, (_, i) => name.charCodeAt(i)).reduce((a, b) => a + b, 0) % HUES.length] ?? 18;
}

export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');
  const hue = hueOf(name);
  return (
    <span
      className="avatar"
      style={{ width: size, height: size, fontSize: size * 0.38, ['--hue' as string]: String(hue) }}
      aria-hidden="true"
    >
      {initials || '?'}
    </span>
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={on ? 'toggle on' : 'toggle'}
      onClick={() => {
        onChange(!on);
      }}
    >
      <motion.span layout className="toggle-knob" transition={{ type: 'spring', stiffness: 600, damping: 34 }} />
    </button>
  );
}

/** A panel that slides in from the right. */
export function Sheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="sheet-layer">
          <motion.div className="sheet-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.aside
            className="sheet"
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={{ x: '104%' }}
            animate={{ x: 0 }}
            exit={{ x: '104%' }}
            transition={{ type: 'spring', stiffness: 380, damping: 40 }}
          >
            <header className="sheet-head">
              <h2>{title}</h2>
              <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
                <X size={18} />
              </button>
            </header>
            {children}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}

export function Empty({ icon, title, text, children }: { icon: ReactNode; title: string; text: string; children?: ReactNode }) {
  return (
    <motion.div className="empty" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      <div className="empty-icon">{icon}</div>
      <h3>{title}</h3>
      <p>{text}</p>
      {children}
    </motion.div>
  );
}

export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="loading" role="status" aria-label={label}>
      <span />
      <span />
      <span />
    </div>
  );
}

export function Pulse({ tone = 'accent' }: { tone?: 'accent' | 'green' | 'red' }) {
  return <span className={`pulse pulse-${tone}`} aria-hidden="true" />;
}
