import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import type { SyntheticEvent } from 'react';
import { auth, messageOf } from '../lib/api';
import type { Me } from '../lib/api';
import { Alert } from '../ui/fields';

type Mode = 'sign-up' | 'log-in';

export function SignIn({ onDone }: { onDone: (me: Me) => void }) {
  const [mode, setMode] = useState<Mode>('sign-up');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isNew = mode === 'sign-up';

  const submit = (e: SyntheticEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    (isNew ? auth.signUp(name, email, password) : auth.logIn(email, password))
      .then(onDone)
      .catch((err: unknown) => {
        setError(messageOf(err));
        setBusy(false);
      });
  };

  return (
    <div className="auth">
      <motion.div className="auth-story" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
        <span className="brand">
          <span className="brand-mark" aria-hidden="true" />
          huddle
        </span>
        <h1>
          One call. <em>The right person</em> handles it.
        </h1>
        <p className="lede">
          For families who look after someone from far away. They call one number and talk normally. Huddle works out what they
          need and gets the right person in your circle on the phone.
        </p>
        <ol className="auth-steps">
          <li>
            <span>01</span>Make a circle for the person you look after
          </li>
          <li>
            <span>02</span>Add the people who help, and their job
          </li>
          <li>
            <span>03</span>Write what should happen, in plain English
          </li>
          <li>
            <span>04</span>Watch every call and text on the activity page
          </li>
        </ol>
      </motion.div>

      <motion.form className="auth-card" onSubmit={submit} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.08 }}>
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

        <h2>{isNew ? 'Start your family’s Huddle' : 'Welcome back'}</h2>

        <AnimatePresence initial={false}>
          {isNew && (
            <motion.label className="field" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
              <span className="field-label">Your name</span>
              <input
                value={name}
                autoComplete="name"
                placeholder="Rahul"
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
      </motion.form>
    </div>
  );
}
