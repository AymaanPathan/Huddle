import { createServer } from 'node:http';
import express from 'express';
import { config } from './config.js';
import { events } from './events.js';
import { attachRelayServer } from './relay/server.js';
import { voiceRouter } from './routes/voice.js';

const app = express();
app.use(express.urlencoded({ extended: false })); // Twilio webhooks are form-encoded
app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ ok: true, account: config.accountLabel, voiceMode: config.voiceMode });
});

app.use('/voice', voiceRouter);

// Day 4: log what the AI understood. Day 5+ the care-plan engine acts on it.
events.on('situation', ({ callSid, situation }) => {
  const isEmergency = situation.category.startsWith('emergency');
  const icon = isEmergency ? '🚨 EMERGENCY' : 'ℹ️ situation';
  console.log(`[${callSid}] ${icon}: ${situation.category} (${situation.urgency})`);
  console.log(`[${callSid}]   summary: ${situation.summary}`);
  console.log(`[${callSid}]   state:   ${situation.parent_state}`);
  if (situation.person_requested) console.log(`[${callSid}]   wants:   ${situation.person_requested}`);
});

const server = createServer(app);
attachRelayServer(server);

server.listen(config.port, () => {
  console.log(`Huddle backend on http://localhost:${config.port} (account: ${config.accountLabel}, voice: ${config.voiceMode})`);
  if (!config.publicUrl) {
    console.log('PUBLIC_URL not set. Start ngrok and put its https URL in your .env file.');
    return;
  }
  console.log(`Twilio voice webhook: ${config.publicUrl}/voice/incoming`);
  if (config.voiceMode === 'ai') {
    console.log(`AI model: ${config.ai.model} (effort ${config.ai.effort}), language: ${config.voice.language}`);
  }
});
