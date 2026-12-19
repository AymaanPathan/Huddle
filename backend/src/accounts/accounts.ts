import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';

// Anyone can sign up. An account owns its circles, and sees nothing else.

export interface Account {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

export const SignUpSchema = z.object({
  name: z.string().trim().min(1, 'Add your name.').max(60, 'That name is too long.'),
  email: z.email('That email address does not look right.').trim().toLowerCase().max(200),
  password: z.string().min(8, 'Use at least 8 characters for the password.').max(200, 'That password is too long.'),
});
export const LogInSchema = z.object({
  email: z.string().trim().toLowerCase().max(200),
  password: z.string().max(200),
});

const GUEST_DOMAIN = '@guest.invalid';
/** Someone trying the demo without signing up. They can't reach real people. */
export const isGuest = (account: Pick<Account, 'email'>): boolean => account.email.endsWith(GUEST_DOMAIN);

/** A mistake the person can fix. The message is shown to them. */
export class AccountError extends Error {}

const SESSION_DAYS = 60;

export class AccountStore {
  constructor(
    private readonly db: DatabaseSync,
    private readonly now: () => Date = () => new Date(),
  ) {}

  signUp(input: z.infer<typeof SignUpSchema>): Account {
    if (this.db.prepare('SELECT 1 FROM accounts WHERE email = ?').get(input.email)) {
      throw new AccountError('There is already an account with this email. Log in instead.');
    }
    const account: Account = { id: randomUUID(), name: input.name, email: input.email, createdAt: this.now().toISOString() };
    this.db
      .prepare('INSERT INTO accounts (id, email, name, password, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(account.id, account.email, account.name, hashPassword(input.password), account.createdAt);
    return account;
  }

  /** An account for trying the demo. Nobody can log in to it again. */
  createGuest(): Account {
    return this.signUp({ name: 'Guest', email: `${randomUUID()}${GUEST_DOMAIN}`, password: randomBytes(24).toString('hex') });
  }

  /** The account, if the email and password match. */
  logIn(email: string, password: string): Account | null {
    const row = this.db.prepare('SELECT * FROM accounts WHERE email = ?').get(email);
    // Hash anyway, so a wrong email takes as long as a wrong password.
    const ok = checkPassword(password, row ? String(row.password) : DUMMY_HASH);
    return row && ok ? toAccount(row) : null;
  }

  /** A new session token for the browser. Only its hash is stored. */
  startSession(accountId: string): string {
    const token = randomBytes(32).toString('base64url');
    this.db.prepare('INSERT INTO sessions (token_hash, account_id, created_at) VALUES (?, ?, ?)').run(sha256(token), accountId, this.now().toISOString());
    return token;
  }

  bySession(token: string): Account | null {
    if (!token) return null;
    const row = this.db
      .prepare('SELECT a.*, s.created_at AS session_at FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.token_hash = ?')
      .get(sha256(token));
    if (!row) return null;
    const age = this.now().getTime() - Date.parse(String(row.session_at));
    if (age > SESSION_DAYS * 86_400_000) {
      this.endSession(token);
      return null;
    }
    return toAccount(row);
  }

  endSession(token: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
  }

  /** Guests don't count. */
  count(): number {
    return Number(this.db.prepare('SELECT COUNT(*) AS n FROM accounts WHERE email NOT LIKE ?').get(`%${GUEST_DOMAIN}`)?.n ?? 0);
  }
}

export const SESSION_MAX_AGE_MS = SESSION_DAYS * 86_400_000;

function toAccount(row: Record<string, unknown>): Account {
  return { id: String(row.id), name: String(row.name), email: String(row.email), createdAt: String(row.created_at) };
}

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

function hashPassword(password: string): string {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${scryptSync(password, salt, 64).toString('hex')}`;
}

function checkPassword(password: string, saved: string): boolean {
  const [salt = '', hash = ''] = saved.split(':');
  const expected = Buffer.from(hash, 'hex');
  const actual = scryptSync(password, Buffer.from(salt, 'hex'), 64);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

const DUMMY_HASH = hashPassword(randomBytes(12).toString('hex'));
