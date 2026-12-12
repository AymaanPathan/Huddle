// All settings come from environment variables, so switching between the
// trial and paid Twilio accounts is just a different .env file.

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing environment variable ${name}. Copy .env.example to .env and fill it in.`);
  }
  return value;
}

export interface Config {
  port: number;
  accountLabel: string;
  publicUrl: string;
  validateTwilioSignature: boolean;
  twilio: {
    accountSid: string;
    authToken: string;
    phoneNumber: string;
  };
}

export const config: Config = {
  port: Number(process.env.PORT ?? 3000),
  accountLabel: process.env.ACCOUNT_LABEL ?? 'default',
  publicUrl: (process.env.PUBLIC_URL ?? '').replace(/\/$/, ''),
  validateTwilioSignature: process.env.VALIDATE_TWILIO_SIGNATURE !== 'false',
  twilio: {
    accountSid: required('TWILIO_ACCOUNT_SID'),
    authToken: required('TWILIO_AUTH_TOKEN'),
    phoneNumber: required('TWILIO_PHONE_NUMBER'),
  },
};
