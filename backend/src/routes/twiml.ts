import type { Response } from 'express';

export function sendTwiml(res: Response, twiml: { toString(): string }): void {
  res.type('text/xml').send(twiml.toString());
}

/** The private conference where the parent and the person in charge meet. */
export function conferenceName(incidentId: string): string {
  return `huddle-${incidentId}`;
}

export function queryText(req: { query: Record<string, unknown> }, name: string): string {
  const value = req.query[name];
  return typeof value === 'string' ? value : '';
}
