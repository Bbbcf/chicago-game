# Chicago: Street Life — Alpha 0.2 (Vercel / Android deploy)

This is a deployment-oriented conversion of Alpha 0.1. The PlayCanvas city and controls remain in the browser. The old persistent Express + Colyseus server has been removed and replaced with Vercel Node.js Functions, Neon Postgres auth, and Upstash Redis room/event storage.

## Important limitations

- Vercel WebSocket connections are pinned to a Function instance and close when the Function reaches its maximum duration. On Hobby this is 300 seconds. The client reconnects and re-authenticates, but this is not a dedicated game server.
- Redis Pub/Sub is used to fan out room events across function instances. This is an experimental prototype; do not assume 20-player stability or production-grade authoritative movement/anti-cheat. Test with multiple devices and inspect Vercel/Upstash usage.
- A Vercel WebSocket function and Redis subscriber are long-lived only within the platform's invocation limits. Expect occasional reconnects.
- Email verification, password reset, moderation, rate limiting, persistent character progression, and authoritative combat/vehicle systems are not implemented.

## Create the services (all from Android browser)

1. Create a GitHub account/repository and upload this entire folder. Keep `api/`, `client/`, `database/`, `package.json`, and `vercel.json` at repository root. Do not upload `.env` files.
2. Create a Neon project and database. In Neon SQL Editor, paste and run `database/schema.sql`. Copy the pooled connection string and use it as `DATABASE_URL`.
3. Create an Upstash Redis database. Copy the REST URL and REST token.
4. Import the GitHub repository into Vercel. Framework preset: Other. Build command: `npm run build`. Output directory: `client/dist`. Install command: `npm install` (default). All build dependencies are declared at repository root.
5. In Vercel Project → Settings → Environment Variables, add: `DATABASE_URL`, `JWT_SECRET`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`. Set them for Production (and Preview if you will test Preview). `JWT_SECRET` must be a random secret of at least 32 characters. Never put these values in client files or GitHub.
6. Redeploy after adding variables. Open the Vercel deployment URL on your phone. Register with a test email/password.

## Android-only upload tips

- Use Chrome and enable Desktop site for GitHub/Vercel dashboards if buttons are missing.
- On GitHub, create a repository, then use Add file → Upload files. Upload the extracted project contents, not the ZIP as a single file. If the mobile page cannot upload folders, use GitHub's web editor to create files or a browser-based GitHub Codespaces session; Codespaces may require billing/availability and is not required by the source itself.
- Do not commit `.env`, tokens, or passwords.

## Environment variables

| Name | Where to get it |
|---|---|
| `DATABASE_URL` | Neon → Connect → pooled connection string |
| `JWT_SECRET` | Generate a random secret (32+ characters) |
| `UPSTASH_REDIS_REST_URL` | Upstash database → REST URL |
| `UPSTASH_REDIS_REST_TOKEN` | Upstash database → REST token |

## API routes

- `POST /api/auth/register` — JSON `{ "email": "...", "password": "..." }`
- `POST /api/auth/login` — same JSON shape
- `GET /api/ws` — WebSocket endpoint. First message must be `{ "type":"auth", "token":"JWT", "name":"Character" }`.

## Test checklist

1. Register/login on deployed URL.
2. Open same URL on a second device/browser and use a different account.
3. Verify chat and movement snapshots.
4. Wait at least 5 minutes and verify automatic reconnect.
5. Check Vercel Function logs and Upstash metrics for errors/usage.

## Local development

The deployment target is Vercel. The `api/ws.ts` WebSocket upgrade is platform-specific and should be tested through Vercel's WebSocket development workflow, not assumed to work with plain `vite dev`.
