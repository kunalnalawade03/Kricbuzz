# Krikbuzz Live

Production-quality real-time cricket application.

**Current status:** Day 3 — Native WebSocket broadcasting (`/ws?matchId=<id>&since=<seq>`), race-condition-free missed-ball replay from PostgreSQL, heartbeat ping/pong, slow-consumer protection, frontend live WebSocket integration with exponential-backoff reconnect (zero polling), 50-client load test script, plus complete Day 1 auth & Day 2 cricket engine.

> See [ARCHITECTURE.md](./ARCHITECTURE.md) for sequence diagrams, replay algorithm, race-condition handling, and Redis Pub/Sub scaling design.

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

Then generate the Prisma client and apply migrations:

```bash
cd backend
npx prisma generate
npx prisma migrate dev --name init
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

## Implemented Endpoints (Days 1–2)

| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Returns exact `{"status":"ok"}` |
| `POST` | `/api/auth/signup` | Public | Creates a `FAN` user (ignores client-supplied role), hashes password with bcrypt, returns `{ user, token }` |
| `POST` | `/api/auth/login` | Public | Verifies credentials, returns `{ user, token }` |
| `GET` | `/api/auth/me` | JWT | Returns authenticated user profile (no `passwordHash`) |
| `GET` | `/api/auth/admin/verify` | JWT (`ADMIN`) | Verifies server-side `ADMIN` role authorization |
| `GET` | `/api/matches` | Public | Lists matches with live scoreboard summaries |
| `GET` | `/api/matches/:id` | Public | Returns full match detail, scoreboard, batters/bowler, over-by-over summary, and recent balls |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Public | Returns `{ balls: [...] }` strictly sorted by `seq ASC` for `seq > since` |
| `POST` | `/api/matches/:id/simulate` | JWT (`ADMIN`) | Triggers `{ action: "step" | "start" | "stop" }` safely (prevents duplicate simulator loops; `FAN` receives `403`) |

## Reserved Route Modules (Return `501 Not Implemented`)

- `POST / PATCH / DELETE /api/matches` (JWT + `ADMIN`)
- `/api/users` (JWT + `ADMIN`)
- `/api/teams`
- `/api/commentary`
- `/api/predictions`
- `/api/ai`

## Role Promotion / Admin Seeding

Public signup always assigns the `FAN` role server-side. To create or update an `ADMIN` account without hardcoding secrets, set `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` (and optionally `SEED_ADMIN_NAME`) in `backend/.env`, then run:

```bash
npm run db:seed
```

Authentication endpoints (`POST /api/auth/signup`, `POST /api/auth/login`) are also protected by rate limiting (`express-rate-limit`).
