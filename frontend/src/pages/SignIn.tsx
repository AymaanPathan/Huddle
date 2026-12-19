import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import type { SyntheticEvent } from 'react';
import { auth, messageOf } from '../lib/api';
import type { Me } from '../lib/api';
import { Alert } from '../ui/fields';

type Mode = 'sign-up' | 'log-in';

export function SignIn({ onDone, onDemo }: { onDone: (me: Me) => void; onDemo: () => Promise<void> }) {
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="auth">
      <motion.div className="auth-story" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
        <span className="brand">
          <span className="brand-mark" aria-hidden="true" />
          huddle
        </span>
        <h1>
          Say what you need. <em>The right person</em> does it.
        </h1>
        <p className="lede">
          Make a space with the people you count on: family, friends, a neighbour. Huddle asks them by text or phone, finds someone else when they can’t,
          and shows you who is doing what.
        </p>
        <div className="row">
          <button
            type="button"
            className="btn btn-ghost"
            disabled={opening}
            onClick={() => {
              setOpening(true);
              onDemo().catch((err: unknown) => {
                setError(messageOf(err));
                setOpening(false);
              });
            }}
          >
            {opening ? 'Opening the demo…' : 'Try the demo without an account'}
          </button>
        </div>
        {error && <Alert>{error}</Alert>}
      </motion.div>
      <motion.div className="auth-card" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.08 }}>
        <AccountForm title="Start your Huddle" onDone={onDone} />
      </motion.div>
    </div>
  );
}

/** Create an account, or log in. Also used when someone opens an invitation. */
export function AccountForm({ title, startName = '', onDone }: { title: string; startName?: string; onDone: (me: Me) => void }) {
  const [mode, setMode] = useState<Mode>('sign-up');
  const [name, setName] = useState(startName);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isNew = mode === 'sign-up';

  const submit = (e: SyntheticEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    (isNew ? auth.signUp(name, email, password) : auth.logIn(email, password)).then(onDone).catch((err: unknown) => {
      setError(messageOf(err));
      setBusy(false);
    });
  };

  return (
    <form className="account-form" onSubmit={submit}>
      <div className="segmented auth-switch" role="tablist">
        {(['sign-up', 'log-in'] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            className={mode === m ? 'on' : ''}
            onClick={() => {
              setMode(m);
              setError(null);
            }}
          >
            {m === 'sign-up' ? 'Create account' : 'Log in'}
          </button>
        ))}
      </div>

      <h2>{isNew ? title : 'Welcome back'}</h2>

      <AnimatePresence initial={false}>
        {isNew && (
          <motion.label className="field" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
            <span className="field-label">Your name</span>
            <input
              value={name}
              autoComplete="name"
              placeholder="Alex"
              onChange={(e) => {
                setName(e.target.value);
              }}
            />
          </motion.label>
        )}
      </AnimatePresence>
      <label className="field">
        <span className="field-label">Email</span>
        <input
          type="email"
          value={email}
          autoComplete="email"
          placeholder="you@example.com"
          onChange={(e) => {
            setEmail(e.target.value);
          }}
        />
      </label>
      <label className="field">
        <span className="field-label">Password</span>
        <input
          type="password"
          value={password}
          autoComplete={isNew ? 'new-password' : 'current-password'}
          placeholder={isNew ? 'At least 8 characters' : ''}
          onChange={(e) => {
            setPassword(e.target.value);
          }}
        />
      </label>

      {error && <Alert>{error}</Alert>}

      <button type="submit" className="btn btn-primary auth-submit" disabled={busy || !email || !password || (isNew && !name.trim())}>
        {busy ? 'One moment…' : isNew ? 'Create account' : 'Log in'}
      </button>
    </form>
  );
}
