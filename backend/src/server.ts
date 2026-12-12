import express from 'express';
import { config } from './config.js';
import { voiceRouter } from './routes/voice.js';

const app = express();
app.use(express.urlencoded({ extended: false })); // Twilio webhooks are form-encoded
app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ ok: true, account: config.accountLabel });
});

app.use('/voice', voiceRouter);

app.listen(config.port, () => {
  console.log(`Huddle backend on http://localhost:${config.port} (account: ${config.accountLabel})`);
  if (config.publicUrl) {
    console.log(`Twilio voice webhook: ${config.publicUrl}/voice/incoming`);
  } else {
    console.log('PUBLIC_URL not set. Start ngrok and put its https URL in your .env file.');
  }
});
