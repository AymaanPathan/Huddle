# Huddle

**A phone number for parents who live alone, and a care plan for the family that lives far away.**

The parent calls one number and talks normally in Hindi, English or a mix of both, on any phone, including a keypad phone or a landline. In an emergency, Huddle rings several family members at once. The first to press 1 takes charge, hears a short briefing and is connected to the parent. Everyone else gets an SMS.

Built for the [Twilio Voice AI Hackathon](https://twilio.devpost.com/) (Track 1: The Voice AI Agent).

> 🚧 Work in progress. See [docs/project.md](docs/project.md) for the full product.

## Repository layout

| Folder | What's in it |
|---|---|
| `backend/` | Node.js + Express server that handles Twilio voice webhooks |
| `frontend/` | Family page: how the parent is doing, live, and the care workflows (React, TypeScript) |
| `docs/` | Product overview |

## Run the backend locally

You need Node.js 22.13 or newer, a paid (upgraded) Twilio account with a phone number, an API key for one AI ([Groq](https://console.groq.com/keys), NVIDIA or Claude), and [ngrok](https://ngrok.com/download).

```bash
cd backend
npm install
cp .env.example .env.paid                        # then fill in your Twilio and AI keys
mkdir data && cp family.example.json data/family.json   # then fill in the family's phone numbers
```

1. Start a tunnel in one terminal and copy the `https://…ngrok-free.app` URL:
   ```bash
   ngrok http 3000
   ```
2. Put that URL in `.env.paid` as `PUBLIC_URL`.
3. Start the server in a second terminal:
   ```bash
   npm run dev:paid
   ```
4. Point your Twilio number at the server (run again whenever the ngrok URL changes):
   ```bash
   npm run webhook:paid
   ```
5. Build the family page once, then restart the server. It prints a private link for the family:
   ```bash
   cd ../frontend && npm install && npm run build
   ```
   Open the link, write what should happen in plain English, check the drawing and save it. (`npm run plan` does the same in the terminal.)
6. Call your Twilio number from the parent's phone. The call is rejected (so it's free) and Huddle calls back within a few seconds.

### Useful scripts

| Command | What it does |
|---|---|
| `npm run dev:paid` | Start the server with auto-reload (TypeScript via tsx) |
| `npm run plan` | Write or change the care plan in plain English |
| `npm run demo` | Open the family page with a pretend family and play an emergency (no calls, no cost) |
| `npm run chat` | Talk to the phone AI by typing (no phone call, no Twilio cost) |
| `npm run simulate` | Pretend to be Twilio and drive a full call through the local server |
| `npm run call:paid -- +91…` | Have Twilio call your phone |
| `npm test` | Run the tests (no real calls or messages) |
| `npm run check` | Type-check, lint and test |
| `npm run lint:fix` | Auto-fix lint issues |
| `npm run build` / `npm start` | Compile to `dist/` and run the compiled server |

### What happens in an emergency

1. The AI understands that the parent has fallen or is unwell, and keeps talking with them.
2. The care plan engine rings the family in the planned order. Anyone asleep in their time zone is texted instead, or called last.
3. The first person to press 1 takes charge and hears a short briefing. The other phones stop ringing and get an SMS.
4. The helper and the parent are joined in a Twilio Conference. If the helper leaves first, the AI comes back.
5. If nobody answers, everyone is texted and the parent is told what to do.

The AI only understands the situation. Who gets called, and when, is decided by ordinary tested code in `backend/src/care/`.

## Built with

- Twilio Programmable Voice and **ConversationRelay** (real-time speech-to-text and text-to-speech over WebSocket), with Deepgram transcription and ElevenLabs voices
- A switchable AI for the conversation: Groq, NVIDIA or Claude (set `AI_PROVIDER`), streamed token by token so speech starts quickly
- Twilio **Conference**, `<Gather>` and **SMS** for reaching and connecting the family
- Node.js, Express, SQLite, TypeScript, ESLint
- React, React Flow and Motion for the family page, with live updates over server-sent events

## License

[MIT](LICENSE)
