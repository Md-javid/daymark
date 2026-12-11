# Daymark

**Say what you did. Ask your year anything.**

Daymark is a free, open-source work diary you can talk to. Speak or type what happened today and it is filed under the date. Ask it questions about your own record in plain language ("what did I ship in October?", "how was this month?"). It nudges you in the evening if you forgot, and each morning tells you what slipped and what carries over. In December it writes your year back to you.

Built for **Netlify Unwrapped, Week 2: Work tools or year in review**. MIT licensed: self-host it, fork it, sell a hosted version of it.

![Today: a saved entry with the AI reflection](docs/screenshot-today.jpg)
![Ask: a question answered from your own diary](docs/screenshot-ask.jpg)

**Live:** https://daymark-unwrapped.netlify.app

## What it does
| | |
|---|---|
| **Speak** | Record a voice note; Gemini (via Netlify AI Gateway) transcribes it accurately, using your recent lines to get names and terms right. Falls back to your browser's built-in listening when no voice model is connected. |
| **Instant save** | The line appears the moment you press save and a toast confirms where it went. Lines are queued on your device first, so a dropped connection never loses them. |
| **Ask** | Chat over your own record. Answers cite the days they came from. |
| **Month** and **Year** | Stats, a written summary, wins, what is still open, and a shareable year in review. |
| **Reminders** | Web push: evening nudge, morning note. |
| **Team** | Share a daily line with coworkers and get a team brief. |
| **Private by design** | No email or password. Data lives in your Netlify Database, behind a key stored on your device. Export or delete everything in Settings. |

## Netlify primitives
- **Netlify Database** stores everything (`netlify/database/migrations`).
- **Netlify AI Gateway** powers writing (Claude, `server/ai.ts`) and transcription (Gemini, `server/transcribe.ts`) with no API keys in the repo.
- Functions: `netlify/functions/api.mts` (API) and `netlify/functions/remind.mts` (scheduled reminders).

## Run locally
```sh
npm install
npx netlify database migrations apply
npm run dev        # http://localhost:5180
```
Locally, voice uses your browser and AI answers use plain search, because AI Gateway activates only on a deployed site.

## Deploy your own
```sh
npx netlify init
# Netlify UI > Environment variables: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT  (see .env.example)
npx netlify deploy --build --prod
```

## Contributing
Issues and pull requests are welcome. Keep the UI monochrome with red as the only accent, keep copy plain, and keep every feature working without AI.
