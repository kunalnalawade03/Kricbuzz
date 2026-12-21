# Realtime Module (Reserved)

This directory is reserved for the future WebSocket / Socket.IO gateway that will attach to the HTTP server created in `src/server.ts`.

Planned responsibilities:
- Authenticate socket connections using the existing JWT helpers in `src/utils/jwt.ts`.
- Room management per match ID (`match:<id>`).
- Broadcasting ball-by-ball updates, scorecard snapshots, and commentary events.
