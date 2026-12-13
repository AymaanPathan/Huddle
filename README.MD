# Huddle

**A phone number for parents who live alone, and a care plan for the family that lives far away.**

The parent calls one number and talks normally in Hindi, English or a mix of both, on any phone, including a keypad phone or a landline. In an emergency, Huddle rings several family members at once. The first to press 1 takes charge, hears a short briefing and is connected to the parent. Everyone else gets an SMS.

Built for the [Twilio Voice AI Hackathon](https://twilio.devpost.com/) (Track 1: The Voice AI Agent).

> 🚧 Work in progress. See [docs/project.md](docs/project.md) for the full product and [docs/plan.md](docs/plan.md) for the build plan.

## Repository layout

| Folder | What's in it |
|---|---|
| `backend/` | Node.js + Express server that handles Twilio voice webhooks |
| `frontend/` | Family dashboard (coming later) |
| `docs/` | Product overview and build plan |

## Run the backend locally

You need Node.js 20.6 or newer, a Twilio account with a phone number, and [ngrok](https://ngrok.com/download).

```bash
cd backend
npm install
cp .env.example .env      # then fill in your Twilio details
```

1. Start a tunnel in one terminal and copy the `https://…ngrok-free.app` URL:
   ```bash
   ngrok http 3000
   ```
2. Put that URL in `.env` as `PUBLIC_URL`.
3. Start the server in a second terminal:
   ```bash
   npm run dev
   ```
4. Point your Twilio number at the server (run again whenever the ngrok URL changes):
   ```bash
   npm run webhook
   ```
5. Call your Twilio number. You'll hear a greeting from Huddle.

### Useful scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the server with auto-reload (TypeScript via tsx) |
| `npm run chat` | Talk to the phone AI by typing (no phone call, no Twilio cost) |
| `npm run simulate` | Pretend to be Twilio and drive a full call through the local server |
| `npm run call:paid -- +91…` | Have Twilio call your phone |
| `npm run check` | Type-check and lint |
| `npm run lint:fix` | Auto-fix lint issues |
| `npm run build` / `npm start` | Compile to `dist/` and run the compiled server |

### Switching between Twilio accounts

Keep one env file per account, `.env.trial` and `.env.paid`, and use the matching scripts:

```bash
npm run dev:trial   &&   npm run webhook:trial
npm run dev:paid    &&   npm run webhook:paid
```

## Built with

- Twilio Programmable Voice and **ConversationRelay** (real-time speech-to-text and text-to-speech over WebSocket), with Deepgram transcription and ElevenLabs voices
- A switchable AI for the conversation: Groq, NVIDIA or Claude (set `AI_PROVIDER`), streamed token by token so speech starts quickly
- Node.js, Express, TypeScript, ESLint

## License

[MIT](LICENSE)
