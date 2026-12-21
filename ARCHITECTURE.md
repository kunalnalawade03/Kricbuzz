# Krikbuzz Live — System Architecture

## 1. HTTP & WebSocket Server Architecture

Both the REST API (Express) and the native WebSocket server (`ws`) share a single Node.js `http.Server` created in `backend/src/server.ts`.

- **HTTP API:** `createApp()` in `backend/src/app.ts` handles `/api/*` (health, auth, matches, replay, admin simulate, and reserved future routes).
- **WebSocket Gateway:** `attachWebSocketServer(server)` in `backend/src/realtime/wsServer.ts` attaches a `WebSocketServer({ noServer: true })` to the HTTP server's `upgrade` event and handles **only** pathname `/ws`.
- **Vite Dev Proxy:** `frontend/vite.config.ts` proxies both `/api` → `http://localhost:4000` and `/ws` → `ws://localhost:4000` (`ws: true`).
- **Endpoint Contract:**
  ```text
  ws://<host>/ws?matchId=<id>&since=<seq>
  ```
  - `matchId` (required): validated against PostgreSQL (`400` if missing, `404` if unknown).
  - `since` (optional): non-negative integer (`400` if invalid). When provided, the server replays every committed ball with `seq > since` before delivering live events. When omitted, the client subscribes live-only.

## 2. Live Ball Broadcasting Lifecycle

1. `matchSimulator` generates a delivery via `ballGenerator` (weighted T20 distribution).
2. `scoreCalculator` computes updated innings state and full scoreboard statistics purely from ball data.
3. `matchSimulator` commits `Ball` insert + `Innings` update + `Match` update inside a single `prisma.$transaction`.
4. **Only after the transaction commits** does `matchSimulator` emit `'ball'` on its `EventEmitter`.
5. `SimulatorEventBus` (`backend/src/realtime/eventBus.ts`) forwards the event to a **single** listener registered by `wsServer.ts` (never one listener per client).
6. `MatchRoomManager` (`backend/src/realtime/matchRooms.ts`) serializes the `WsBallMessage` JSON payload **once** and fans it out to every socket in the target match's room.

### Sequence Diagram — Live Broadcast

```mermaid
sequenceDiagram
  participant Sim as matchSimulator
  participant DB as PostgreSQL (Prisma $tx)
  participant Bus as SimulatorEventBus (EventEmitter)
  participant Hub as WebSocket Hub (/ws)
  participant C as Connected Clients (1..50+)

  Sim->>Sim: generateDelivery() + applyDeliveryToInnings()
  Sim->>DB: BEGIN -> INSERT Ball(seq) -> UPDATE Innings/Match -> COMMIT
  DB-->>Sim: Committed row (guaranteed durable)
  Sim->>Bus: emit('ball', MatchBallEvent)
  Bus->>Hub: Single listener invoked
  Hub->>Hub: formatBallEvent() & JSON.stringify() ONCE
  par Fan-out to match room
    Hub->>C: { type: "ball", seq, matchId, inningsId, overNumber, ballNumber, runs, ... }
  end
```

## 3. Match Room Management & Slow-Consumer Safety

- Rooms are stored in `Map<string, Set<TrackedClient>>` (`MatchRoomManager`).
- Match streams are strictly isolated by `matchId`.
- Empty rooms are deleted immediately when the last client disconnects.
- Outbound payloads are skipped if `ws.readyState !== OPEN`.
- Stalled slow consumers whose `ws.bufferedAmount` exceeds `1 MiB` are terminated so a single bad connection cannot block or exhaust memory for healthy subscribers.
- Periodic heartbeat `ping`/`pong` (default `30000ms`, configurable via `WS_HEARTBEAT_INTERVAL_MS`) detects and terminates unresponsive dead sockets.

## 4. Reconnection Replay & Race-Condition Prevention

A naive "query DB first, then subscribe" approach can lose balls committed between the query and subscription. Krikbuzz Live prevents both **gaps** and **duplicates** using a per-client state machine (`replaying → live → closed`):

1. **Immediate Subscription:** Immediately after upgrade validation (synchronously, before any `await`), the client joins its match room with `state = 'replaying'`, `lastSentSeq = since`, and an empty `queue = []`.
2. **Live Buffering:** While PostgreSQL replay runs, any live `'ball'` event broadcast to the room is appended to `client.queue` instead of being sent out of order.
3. **Paginated DB Replay:** `replayBallsFromDb` queries PostgreSQL in ascending `seq` order (`seq > cursor`, page size `200`, indexed on `(matchId, seq)`), advancing `client.lastSentSeq` on every sent delivery.
4. **Gap Check:** Before going live, if `client.queue` contains an event whose `seq > client.lastSentSeq + 1`, the server performs a targeted catch-up DB query (`gt: lastSentSeq, lt: earliestQueuedSeq`).
5. **Atomic Queue Flush & Transition:** In a single synchronous JavaScript event-loop turn (no `await`), queued events are sorted by `seq ASC`, deduplicated (`seq <= lastSentSeq` skipped), sent in order, and `client.state` flips to `'live'`.

### Sequence Diagram — Reconnection & Replay

```mermaid
sequenceDiagram
  participant C as Reconnecting Client
  participant Hub as WebSocket Hub (/ws)
  participant Room as MatchRoomManager
  participant DB as PostgreSQL (balls)
  participant Sim as matchSimulator

  C->>Hub: Upgrade /ws?matchId=demo&since=120
  Hub->>DB: Validate matchId exists
  DB-->>Hub: OK
  Hub->>Room: join('demo', client{ state: 'replaying', lastSentSeq: 120, queue: [] })
  Hub->>DB: SELECT * FROM balls WHERE matchId='demo' AND seq > 120 ORDER BY seq ASC LIMIT 200
  Sim-->>Room: Live ball seq=125 committed during replay
  Room->>Room: client.state == 'replaying' -> queue.push(seq=125)
  DB-->>Hub: Rows [121, 122, 123, 124, 125]
  Hub->>C: Send 121, 122, 123, 124, 125 (replayed: true, lastSentSeq=125)
  Hub->>Hub: Drain queue synchronously (skip seq=125 <= 125)
  Hub->>Hub: Flip client.state = 'live'
  Sim-->>Room: Live ball seq=126
  Room->>C: Send 126 (replayed: false, lastSentSeq=126)
```

## 5. Sequence Number Guarantees

- Every `Ball` row has a monotonically increasing integer `seq` per match enforced by PostgreSQL `UNIQUE (matchId, seq)` and indexed by `(matchId, seq)`.
- The simulator guards each match with an in-flight lock so concurrent ticks cannot collide.
- Clients independently deduplicate using `lastSeqRef` on reconnect and message arrival.

## 6. Fifty-Client Load Test Methodology

Script: `backend/src/scripts/loadTestWs.ts` (`npm run loadtest:ws` in `backend/`).

1. Fetches current `lastSeq` from `GET /api/matches/demo`.
2. Opens **50 simultaneous native WebSocket clients** to `ws://localhost:4000/ws?matchId=demo&since=<lastSeq>`.
3. Waits for the live simulator to emit consecutive deliveries.
4. Measures per-client delivery latency (`receivedAt - ball.createdAt`), maximum fan-out spread across clients, missing sequence count, and duplicate sequence count.
5. Pass criterion: **50/50 clients connected, 0 missing sequences, 0 duplicates, max latency ≤ 1000ms**.

## 7. Scalability Limitations & Future Redis Pub/Sub Design

**Current single-instance limitations:**
- Room subscriptions (`Map<string, Set<TrackedClient>>`) and simulator loops live inside one Node.js process.
- Running multiple backend replicas behind a load balancer requires cross-instance event distribution and a distributed simulator leader lock (e.g., PostgreSQL advisory lock or Redis lease).

**Redis Pub/Sub drop-in path:**
- `backend/src/realtime/eventBus.ts` defines the `RealtimeEventBus` interface.
- A future `RedisPubSubEventBus` would:
  1. Publish committed `MatchBallEvent` payloads to channel `krikbuzz:match:<matchId>:balls` (or `krikbuzz:balls`) right after the DB transaction commits.
  2. Subscribe every backend instance to the Redis channel and invoke the existing `rooms.broadcastBall(message)` fan-out.
  3. Keep PostgreSQL as the sole replay source of truth so reconnecting clients can land on *any* replica and still replay missed balls accurately with zero gaps or duplicates.

## 8. Predictions & Automatic Scoring Architecture (Day 4)

- **Data model (`predictions`):** `UNIQUE (userId, matchId, inningsNumber, overNumber)` guarantees one prediction per user per over even under concurrent parallel requests (`P2002` → `HTTP 409`).
- **Concurrency control:** Both `submitPrediction` and `matchSimulator.simulateNextBall` acquire a row-level lock (`SELECT "id" FROM "innings" WHERE "id" = $id FOR UPDATE`) inside `prisma.$transaction`, preventing any prediction from slipping in as `OPEN` once the target over's first delivery commits.
- **Lifecycle:** `OPEN` (before target over starts) → `LOCKED` (atomically when the first delivery of the target over commits, including illegal wides/no-balls; future never-started overs are also locked if an innings ends early) → `SETTLED` (after 6 legal balls complete the over, or for a started-but-incomplete final over when an innings ends early).
- **Idempotent settlement:** `settleOverPredictions` runs inside `prisma.$transaction`, aggregates `SUM(runs + extras)` strictly from persisted `Ball` rows (zero deliveries = never settled), and updates only rows matching `status IN ('OPEN', 'LOCKED') AND settledAt IS NULL`.
- **Leaderboard:** `GET /api/matches/:id/leaderboard` aggregates directly in PostgreSQL (`SUM`, `COUNT(*) FILTER`) with deterministic tie-breaking (`totalPoints DESC`, `correctPredictions DESC`, `accuracy DESC`, `name ASC`, `userId ASC`).
- **Realtime events:** `matchEventPublisher` broadcasts `prediction_submitted`, `prediction_locked`, `prediction_settled`, and `leaderboard_update` over `/ws` without touching the `'ball'` event contract.

## 9. Fan Chat, Rate Limiting & AI Moderation Flow

1. Client calls `POST /api/matches/:id/chat` with `{ text }` + JWT.
2. **PostgreSQL sliding-window rate limiter (`chat_attempts`):** Inside `prisma.$transaction`, acquires `pg_advisory_xact_lock(hashtextextended($userId, 0))`, counts attempts across **all matches** in the last 10 seconds using PostgreSQL `NOW()`, returns `HTTP 429` with `Retry-After` if `>= 5`, otherwise records the attempt **before** moderation (blocking abusive spam floods from hitting Gemini).
3. **Server-side Gemini moderation:** Returns strict JSON `{ allowed, reason }` validated by Zod (`responseMimeType: 'application/json'`). Fails **closed** (`HTTP 503`) if unconfigured, timed out, errored, or malformed.
4. Abusive content returns exact `HTTP 422 { "error": "Message rejected by content moderation" }` — never persisted, never broadcast.
5. Accepted messages persist in `chat_messages` and broadcast `{ type: "chat_message", matchId, message }` only after DB commit.

## 10. Non-Blocking AI Commentary & Grounded Ask the Match

- **AI Commentary (`commentaries`):** `matchSimulator` invokes `commentaryQueue.enqueue(...)` **after** emitting `'ball'` on the event bus. `CommentaryQueue` defers via `queueMicrotask` (so live WebSocket `'ball'` broadcast always fires first), enforces bounded concurrency (`AI_COMMENTARY_CONCURRENCY`) and transient retries (`AI_COMMENTARY_MAX_RETRIES`), enforces `UNIQUE (ballId)` and `UNIQUE (matchId, seq)`, and emits `{ type: "commentary", seq, matchId, text, status }`. When Gemini is unconfigured or fails, rows are marked `FAILED` honestly with a sanitized error message — never fabricated hardcoded text.
- **Ask the Match (`POST /api/matches/:id/ask`):** `classifyMatchQuestion` detects intent → `getVerifiedMatchStats` queries PostgreSQL and computes exact numerical results in backend code → `buildGroundedContext` packages ONLY verified facts (refusing out-of-scope or empty-data queries immediately without calling Gemini) → sends `{ question, verifiedFacts }` to Gemini with strict JSON schema validation (`{ answer, supported }`).

## 11. Day 4 WebSocket Event Contracts

All non-ball events share the existing `/ws?matchId=<id>&since=<seq>` room hub without altering `{ type: "ball", seq, ... }`:

- `prediction_submitted`: `{ type, matchId, innings, over, predictionCount }`
- `prediction_locked`: `{ type, matchId, innings, over, lockedCount }`
- `prediction_settled`: `{ type, matchId, innings, over, actualRuns, actualBucket, settledCount }`
- `leaderboard_update`: `{ type, matchId, leaderboard: [{ rank, userId, name, totalPoints, correctPredictions, totalPredictions, settledPredictions, accuracy }] }`
- `chat_message`: `{ type, matchId, message: { id, user, userId, text, createdAt } }`
- `commentary`: `{ type, seq, matchId, text, status: "GENERATED" | "FAILED", error? }`
- `innings_summary`: `{ type, matchId, inningsNumber, highlights: string[], status: "GENERATED" | "FAILED", error? }`

## 12. Bonus Features & Deployment Architecture (Day 5)

### PWA & Offline Scorecard
- Service worker (`frontend/public/sw.js`) caches only the static app shell (`index.html`, `offline.html`, manifest, SVG icons, JS/CSS bundles) using network-first navigation and cache-first static assets.
- Explicitly bypasses `/ws`, `/api/auth/*`, `/api/users/*`, all `/api/*` requests, and non-`GET` methods so sensitive/authenticated data and writes are never cached.
- `frontend/src/utils/offlineCache.ts` stores only public match scorecard snapshots in `localStorage` for offline fallback display, accompanied by a visible stale-data warning and automatic refresh on `window.online`. Prediction and chat forms are disabled offline.

### AI Innings Summary
- `innings_summaries` table enforces `UNIQUE (inningsId)` and `UNIQUE (matchId, inningsNumber)`.
- When `matchSimulator` completes an innings (`completedNow === true`), `inningsSummaryService.generateForInnings` runs asynchronously (non-blocking), builds verified innings stats via `getVerifiedMatchStats`, requests exactly 3 highlights from Gemini (`responseMimeType: 'application/json'`), validates with Zod, persists to PostgreSQL, and broadcasts `innings_summary` over `/ws`.

### Deployment Architecture
- **Backend:** Always-on Node 22 container (`backend/Dockerfile`) executing `prisma migrate deploy && node dist/server.js`, exposing HTTP `/api/*` and WebSocket `/ws` on the same port with `/api/health` readiness probe.
- **Database:** Managed PostgreSQL 16 with persistent volume and 4 Prisma migrations.
- **Frontend:** Static Vite build served behind Nginx (`frontend/nginx.conf`) or Netlify (`frontend/netlify.toml`) / Render (`render.yaml`) with SPA fallback rewrites (`/* -> /index.html`).
- **Gemini AI:** Strictly backend-only (`GEMINI_API_KEY` absent from frontend bundle, verified via bundle scan).
