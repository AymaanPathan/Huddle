import type { NextFunction, Request, Response } from 'express';
import twilio from 'twilio';
import { config } from '../config.js';

// Rejects requests that did not come from Twilio.
// Twilio signs the public (ngrok) URL, so we validate against PUBLIC_URL,
// not the local http://localhost address Express sees.
export function verifyTwilioSignature(req: Request, res: Response, next: NextFunction): void {
  if (!config.validateTwilioSignature) {
    next();
    return;
  }

  if (!config.publicUrl) {
    console.warn('PUBLIC_URL is not set: skipping Twilio signature check.');
    next();
    return;
  }

  const signature = req.header('X-Twilio-Signature') ?? '';
  const url = config.publicUrl + req.originalUrl;
  const params = (req.body ?? {}) as Record<string, string>;
  const valid = twilio.validateRequest(config.twilio.authToken, signature, url, params);

  if (!valid) {
    console.warn(`Rejected request with bad Twilio signature: ${req.method} ${req.originalUrl}`);
    res.status(403).send('Invalid Twilio signature');
    return;
  }
  next();
}
