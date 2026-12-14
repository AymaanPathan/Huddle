import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { NextFunction, Request, Response } from 'express';

// The server is on the public internet, so the dashboard needs a private link.
// The link carries a key; opening it once stores the key in a cookie that page
// scripts can't read.

const COOKIE = 'huddle_family';
const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

/** Reads the family's key, creating it the first time so the link never changes. */
export function loadAccessKey(path = 'data/access-key.txt'): string {
  if (existsSync(path)) {
    const saved = readFileSync(path, 'utf8').trim();
    if (saved) return saved;
  }
  const key = randomBytes(24).toString('base64url');
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, key, { mode: 0o600 });
  return key;
}

export function signIn(accessKey: string) {
  return (req: Request, res: Response): void => {
    const { key } = (req.body ?? {}) as { key?: unknown };
    if (typeof key !== 'string' || !matches(key, accessKey)) {
      res.status(401).json({ error: 'This family link is not valid.' });
      return;
    }
    res.cookie(COOKIE, key, {
      httpOnly: true,
      sameSite: 'strict',
      secure: req.header('x-forwarded-proto') === 'https',
      maxAge: ONE_YEAR_MS,
    });
    res.json({ ok: true });
  };
}

export function requireFamily(accessKey: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const cookies = (req.header('cookie') ?? '').split(';').map((c) => c.trim());
    const key = cookies.find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) ?? '';
    if (matches(key, accessKey)) next();
    else res.status(401).json({ error: 'Open your private family link first.' });
  };
}

function matches(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
