import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { AccountError, isGuest, LogInSchema, SESSION_MAX_AGE_MS, SignUpSchema } from './accounts.js';
import type { Account, AccountStore } from './accounts.js';

const COOKIE = 'huddle_session';
/** Wrong passwords allowed per email before a pause. */
const MAX_FAILURES = 8;
const PAUSE_MS = 15 * 60_000;
/** New guests per hour, for the whole server. */
const MAX_GUESTS = 120;

/** The signed-in account, set by `requireAccount`. */
export function accountOf(res: Response): Account {
  const account = (res.locals as { account?: Account }).account;
  if (!account) throw new Error('not signed in');
  return account;
}

/** The session in a Cookie header, or "". */
export function sessionToken(cookie = ''): string {
  const cookies = cookie.split(';').map((c) => c.trim());
  return cookies.find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) ?? '';
}
const tokenOf = (req: Request): string => sessionToken(req.header('cookie'));

export function requireAccount(accounts: AccountStore) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const account = accounts.bySession(tokenOf(req));
    if (!account) {
      res.status(401).json({ error: 'Log in first.' });
      return;
    }
    (res.locals as { account?: Account }).account = account;
    next();
  };
}

/**
 * Sign up, log in, log out, and who is signed in.
 * `onSignUp` runs for each new account, e.g. to give it circles that have no owner yet.
 */
export function createAuthRouter(accounts: AccountStore, onSignUp: (account: Account) => void): Router {
  const router = Router();
  let guests: number[] = [];
  const failures = new Map<string, { count: number; since: number }>();

  const startSession = (req: Request, res: Response, account: Account): void => {
    res.cookie(COOKIE, accounts.startSession(account.id), {
      httpOnly: true,
      sameSite: 'lax',
      secure: req.secure || req.header('x-forwarded-proto') === 'https',
      maxAge: SESSION_MAX_AGE_MS,
      path: '/',
    });
    res.json(publicAccount(account));
  };

  router.post('/sign-up', (req, res) => {
    const parsed = SignUpSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Please check the details.' });
      return;
    }
    try {
      const account = accounts.signUp(parsed.data);
      onSignUp(account);
      startSession(req, res, account);
    } catch (err) {
      if (err instanceof AccountError) res.status(409).json({ error: err.message });
      else throw err;
    }
  });

  /** Try the demo without signing up. */
  router.post('/guest', (req, res) => {
    const current = accounts.bySession(tokenOf(req));
    if (current) {
      res.json(publicAccount(current));
      return;
    }
    guests = guests.filter((at) => Date.now() - at < 60 * 60_000);
    if (guests.length >= MAX_GUESTS) {
      res.status(429).json({ error: 'Many people are trying the demo right now. Create an account to start.' });
      return;
    }
    guests.push(Date.now());
    startSession(req, res, accounts.createGuest());
  });

  router.post('/log-in', (req, res) => {
    const { email, password } = LogInSchema.catch({ email: '', password: '' }).parse(req.body);
    const tries = failures.get(email);
    if (tries && tries.count >= MAX_FAILURES && Date.now() - tries.since < PAUSE_MS) {
      res.status(429).json({ error: 'Too many wrong passwords. Wait 15 minutes and try again.' });
      return;
    }
    const account = accounts.logIn(email, password);
    if (!account) {
      const fresh = !tries || Date.now() - tries.since >= PAUSE_MS;
      failures.set(email, fresh ? { count: 1, since: Date.now() } : { ...tries, count: tries.count + 1 });
      res.status(401).json({ error: 'That email and password don’t match.' });
      return;
    }
    failures.delete(email);
    startSession(req, res, account);
  });

  router.post('/log-out', (req, res) => {
    accounts.endSession(tokenOf(req));
    res.clearCookie(COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  router.get('/me', (req, res) => {
    const account = accounts.bySession(tokenOf(req));
    if (account) res.json(publicAccount(account));
    else res.status(401).json({ error: 'Log in first.' });
  });

  return router;
}

export type PublicAccount = Pick<Account, 'id' | 'name' | 'email'> & { guest: boolean };
const publicAccount = (account: Account): PublicAccount => {
  const { id, name, email } = account;
  return { id, name, email, guest: isGuest(account) };
};

export const SESSION_COOKIE = COOKIE;
