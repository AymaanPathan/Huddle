const HOUR_MS = 60 * 60 * 1000;

/** Shared by everything that uses the phone: the limits protect one Twilio account. */
const recent = { calls: [] as number[], texts: [] as number[] };

/** A bug that keeps calling or texting would drain the account, so both are capped. */
export function checkHourlyLimit(what: 'calls' | 'texts', limit: number, setting: string): void {
  const now = Date.now();
  recent[what] = recent[what].filter((at) => now - at < HOUR_MS);
  if (recent[what].length >= limit) throw new Error(`Hourly limit of ${String(limit)} ${what} reached (${setting})`);
  recent[what].push(now);
}
