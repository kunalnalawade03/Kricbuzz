# Krikbuzz Live

Production-quality real-time cricket application.

**Current status:** Day 5 — Complete Krikbuzz Live platform: Day 1 auth & RBAC, Day 2 cricket engine & PostgreSQL persistence, Day 3 native WebSocket broadcasting & race-condition-free replay, Day 4 predictions/leaderboard/chat/moderation/Gemini AI, Day 5 Profile & Admin simulator UI, PWA offline scorecard fallback, AI Innings Summary (3 verified highlights), accessibility polish, Docker/Render/Netlify production configs, and verified 55/55 automated tests + 50-client WS load test.

> **AI Setup:** Set `GEMINI_API_KEY` in `backend/.env` (optional: `GEMINI_MODEL`, `GEMINI_TIMEOUT_MS`, `AI_COMMENTARY_ENABLED`, `AI_COMMENTARY_CONCURRENCY`, `AI_COMMENTARY_MAX_RETRIES`) to enable live Gemini moderation, AI commentary, and Ask the Match. Never put `GEMINI_API_KEY` in `frontend/.env`. Without a key, moderation fails closed (`HTTP 503`), commentary records honestly mark `FAILED`, and Ask the Match returns `503` for supported stats questions — no fake AI text is ever fabricated.

> See [ARCHITECTURE.md](./ARCHITECTURE.md) for sequence diagrams, replay algorithm, race-condition handling, prediction/chat/AI flows, and Redis Pub/Sub scaling design.

## Tech Stack

- **Frontend:** React 19, Vite, TypeScript, Tailwind CSS, React Router
- **Backend:** Node.js, Express, TypeScript, Zod, Helmet, CORS
- **Database:** PostgreSQL + Prisma ORM
- **Auth:** JWT (`jsonwebtoken`) + bcrypt (`bcryptjs`)
- **Testing:** Vitest + Supertest

## Project Structure

```text
krikbuzz-live/
├── docker-compose.yml            # Local PostgreSQL 16 service
├── .env.example                  # Root environment reference
├── package.json                  # Convenience workspace scripts
├── backend/
│   ├── .env.example
│   ├── prisma/schema.prisma      # User & Match models, Role & MatchStatus enums
│   └── src/
│       ├── app.ts                # Express app factory
│       ├── server.ts             # HTTP server bootstrap (ready for WebSocket attach)
│       ├── config/               # Env validation (Zod) & Prisma client singleton
│       ├── middleware/           # JWT auth, role authorization, validation, errors
│       ├── utils/                # bcrypt, JWT, AppError, 501 helper
│       ├── types/                # Express Request augmentation
│       ├── realtime/             # Reserved for future WebSocket / Socket.IO gateway
│       ├── routes/index.ts       # Central /api router
│       ├── modules/
│       │   ├── health/           # GET /api/health -> {"status":"ok"}
│       │   ├── auth/             # signup, login, me, admin verify
│       │   ├── matches/          # Reserved (501)
│       │   ├── users/            # Reserved, admin-protected (501)
│       │   ├── teams/            # Reserved (501)
│       │   ├── commentary/       # Reserved (501)
│       │   ├── predictions/      # Reserved (501)
│       │   └── ai/               # Reserved for future AI features (501)
│       └── __tests__/            # Automated health & auth tests
└── frontend/
    ├── .env.example
    └── src/
        ├── context/AuthContext.tsx
        ├── services/             # Typed API client & auth endpoints
        ├── components/           # Navbar, ProtectedRoute
        └── pages/                # Home, Login, Signup, Admin
```

## Getting Started

### 1. Environment Variables

Copy the example files and set your own strong `JWT_SECRET`:

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

On Windows PowerShell:

```powershell
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
```

### 2. Install Dependencies

```bash
npm run install:all
```

### 3. Start PostgreSQL & Run Migrations

Using Docker Compose:

```bash
npm run db:up
```

Then generate the Prisma client and apply migrations (including Day 4 `predictions`, `chat_messages`, `chat_attempts`, and `commentaries` tables):

```bash
cd backend
npx prisma generate
npx prisma migrate deploy
```

*(Alternatively, point `DATABASE_URL` in `backend/.env` to any existing PostgreSQL 14+ instance.)*

### 4. Run Backend & Frontend

In separate terminals:

```bash
# Terminal 1 — Backend (http://localhost:4000)
npm run dev:backend

# Terminal 2 — Frontend (http://localhost:5173)
npm run dev:frontend
```

The Vite dev server proxies `/api/*` requests to `http://localhost:4000`.

### 5. Run Tests, Load Test & Builds

```bash
npm run test
npm --prefix backend run loadtest:ws   # 50-client live WebSocket load test (backend running)
npm run build
```

## Real-Time WebSocket Endpoint (Day 3)

- **`ws://localhost:4000/ws?matchId=<id>&since=<seq>`** (proxied at `ws://localhost:5173/ws` in local dev)
- Replays every committed delivery with `seq > since` in ascending order before delivering live events (race-condition-safe queue + gap catch-up).
- Emits `{ type: "ball", seq, matchId, inningsId, overNumber, ballNumber, runs, ... }` including `scoreboard` on live events.

## Implemented Endpoints (Days 1–4)

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Returns exact `{"status":"ok"}` |
| `POST` | `/api/auth/signup` | Public | Creates a `FAN` user (ignores client-supplied role), hashes password with bcrypt, returns `{ user, token }` |
| `POST` | `/api/auth/login` | Public | Verifies credentials, returns `{ user, token }` |
| `GET` | `/api/auth/me` | JWT | Returns authenticated user profile (no `passwordHash`) |
| `GET` | `/api/auth/admin/verify` | JWT (`ADMIN`) | Verifies server-side `ADMIN` role authorization |
| `GET` | `/api/matches` | Public | Lists matches with live scoreboard summaries |
| `GET` | `/api/matches/:id` | Public | Returns full match detail, scoreboard, batters/bowler, over-by-over summary, and recent balls |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Public | Returns `{ balls: [...], hasMore }` strictly sorted by `seq ASC` for `seq > since` |
| `POST` | `/api/matches/:id/simulate` | JWT (`ADMIN`) | Triggers `{ action: "step" \| "start" \| "stop" }` safely (prevents duplicate simulator loops; `FAN` receives `403`) |
| `GET` | `/api/matches/:id/predictions` | Optional JWT | Upcoming eligible over and caller's predictions |
| `POST` | `/api/matches/:id/predictions` | JWT | Submits `{ innings, over, bucket: "0-5" \| "6-10" \| "11+" }` before target over starts (DB unique + locked on start) |
| `GET` | `/api/matches/:id/leaderboard` | Public | Real PostgreSQL-aggregated match leaderboard (deterministic tie-break) |
| `GET` | `/api/matches/:id/chat` | Public | Recent persisted fan chat messages |
| `POST` | `/api/matches/:id/chat` | JWT | `{ text }` — 5 msgs/10s DB rate limit (`429`), Gemini moderation (`422` abusive, `503` unavailable), persists & broadcasts |
| `GET` | `/api/matches/:id/commentary` | Public | Persisted AI commentary statuses (`PENDING`, `GENERATED`, `FAILED`) |
| `GET` | `/api/matches/:id/summary` | Public | Bonus B: persisted 3-highlight AI innings summaries |
| `POST` | `/api/matches/:id/ask` | Public | `{ question }` → `{ answer }` grounded strictly in PostgreSQL match stats |

## Prediction & Chat Rules

- **Predictions:** Buckets are exactly `0-5`, `6-10`, `11+`. One prediction per `(userId, matchId, inningsNumber, overNumber)`. Exact bucket = `10 pts`, adjacent = `3 pts`, opposite = `0 pts`. Includes bat runs + all extras. Locks automatically once the first delivery of the target over commits; settles idempotently on over or innings completion.
- **Fan Chat:** Max **5 attempts per user per 10 seconds** across all matches (PostgreSQL `pg_advisory_xact_lock` + `chat_attempts`). Abusive messages return `HTTP 422 { "error": "Message rejected by content moderation" }` and are never stored or broadcast.

## Bonus Features Implemented

- **PWA & Offline Scorecard:** Installable web app (`manifest.webmanifest`, SVG icons, `sw.js`, `offline.html`). Static app shell is cached; auth/API/WS requests are **never** cached by the service worker. The latest public match scorecard is cached in `localStorage` and shown only when offline with a prominent stale-data banner, disabling predictions/chat until reconnected and auto-refreshing on `online`.
- **AI Innings Summary:** When an innings completes, `inningsSummaryService` asynchronously generates and persists **exactly 3 highlights** (batting, bowling, turning point) from verified PostgreSQL stats via Gemini, exposed at `GET /api/matches/:id/summary` and broadcast as `{ type: "innings_summary" }`.

## Production Deployment

Production configs are included (no real secrets committed):
- [render.yaml](./render.yaml) — Render Blueprint (`krikbuzz-postgres`, always-on `krikbuzz-api`, static `krikbuzz-web` with SPA rewrites).
- [backend/Dockerfile](./backend/Dockerfile) — Multi-stage Node 22 Alpine image with `/api/health` healthcheck and `prisma migrate deploy` startup.
- [frontend/Dockerfile](./frontend/Dockerfile) + [frontend/nginx.conf](./frontend/nginx.conf) — Multi-stage Nginx SPA build.
- [frontend/netlify.toml](./frontend/netlify.toml) — Netlify SPA fallback rewrite.

## Verified Test Results

- **Automated tests (`npm run test`):** `8/8` test files, **`55/55` tests passed** (live PostgreSQL + live `gemini-3.5-flash-lite`).
- **50-client WebSocket load test (`npm --prefix backend run loadtest:ws`):**
  - Connected: `50/50` | Deliveries: `100/100` | Missing: `0` | Duplicates: `0`
  - Avg latency: **`15.63 ms`** | Max latency: **`26.00 ms`** | Max fan-out spread: **`4 ms`** (`PASS`)

## AI Usage Log

- **Moderation (`gemini-3.5-flash-lite`):** Server-side strict JSON classification (`allowed`, `reason`); fails closed (`503`) on errors/missing key; abusive content returns `422`.
- **Commentary (`gemini-3.5-flash-lite`):** Non-blocking background queue (`queueMicrotask`, bounded concurrency, retries) using single-delivery facts only.
- **Ask the Match (`gemini-3.5-flash-lite`):** Intent classification + PostgreSQL aggregation + strict JSON response grounded solely in verified facts; out-of-scope questions refused.
- **Innings Summary (`gemini-3.5-flash-lite`):** Async 3-highlight summary strictly from verified completed innings stats.

## Known Limitations

- Single-instance WebSocket rooms and commentary queue (Redis Pub/Sub drop-in interface ready at `backend/src/realtime/eventBus.ts`).
- Wicket Web Push notifications (VAPID) are not configured (placeholders in `.env.example`).
- Standalone `/api/teams` and `/api/matches` CRUD endpoints remain reserved (`501`).
- Public cloud deployment requires user-provided hosting credentials & GitHub remote.

## Reserved Route Modules (Return `501 Not Implemented`)

- `POST / PATCH / DELETE /api/matches` (JWT + `ADMIN`)
- `/api/users` (JWT + `ADMIN`)
- `/api/teams`
- `/api/commentary` (standalone route; match commentary is at `/api/matches/:id/commentary`)
- `/api/predictions` (standalone route; match predictions are at `/api/matches/:id/predictions`)
- `/api/ai` (standalone route; grounded Q&A is at `/api/matches/:id/ask`)

## Role Promotion / Admin Seeding

Public signup always assigns the `FAN` role server-side. To create or update an `ADMIN` account without hardcoding secrets, set `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` (and optionally `SEED_ADMIN_NAME`) in `backend/.env`, then run:

```bash
npm run db:seed
```

Authentication endpoints (`POST /api/auth/signup`, `POST /api/auth/login`) are also protected by rate limiting (`express-rate-limit`).
