import http from 'http';
import { createApp } from './app';
import { env } from './config/env';
import { prisma } from './config/prisma';
import { matchSimulator } from './modules/matches/matchSimulator';
import { attachWebSocketServer } from './realtime/wsServer';

const app = createApp();
const server = http.createServer(app);

// Attach native WebSocket server at /ws?matchId=<id>&since=<seq>
const wsHub = attachWebSocketServer(server, {
  path: '/ws',
  heartbeatIntervalMs: env.WS_HEARTBEAT_INTERVAL_MS,
});

server.listen(env.PORT, () => {
  console.log(`Krikbuzz Live API listening on http://localhost:${env.PORT}`);
  console.log(`Krikbuzz Live WebSocket ready at ws://localhost:${env.PORT}/ws`);
  void matchSimulator.startDemoSimulator().catch((err) => {
    console.error('Failed to start demo match simulator:', err);
  });
});

async function shutdown(signal: string): Promise<void> {
  console.log(`Received ${signal}. Shutting down gracefully...`);
  matchSimulator.stopAll();
  await wsHub.close();
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
