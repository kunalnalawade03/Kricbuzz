import http from 'http';
import { createApp } from './app';
import { env } from './config/env';
import { prisma } from './config/prisma';
import { matchSimulator } from './modules/matches/matchSimulator';

const app = createApp();
const server = http.createServer(app);

// Future WebSocket (e.g., Socket.IO) gateway will attach directly to `server`
// via `src/realtime/` and subscribe to `matchSimulator.on('ball', ...)`.

server.listen(env.PORT, () => {
  console.log(`Krikbuzz Live API listening on http://localhost:${env.PORT}`);
  void matchSimulator.startDemoSimulator().catch((err) => {
    console.error('Failed to start demo match simulator:', err);
  });
});

async function shutdown(signal: string): Promise<void> {
  console.log(`Received ${signal}. Shutting down gracefully...`);
  matchSimulator.stopAll();
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
