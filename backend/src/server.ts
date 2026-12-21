import http from 'http';
import { createApp } from './app';
import { env } from './config/env';
import { prisma } from './config/prisma';

const app = createApp();
const server = http.createServer(app);

// Future WebSocket (e.g., Socket.IO) gateway will attach directly to `server`
// via `src/realtime/` without changing the Express app factory.

server.listen(env.PORT, () => {
  console.log(`Krikbuzz Live API listening on http://localhost:${env.PORT}`);
});

async function shutdown(signal: string): Promise<void> {
  console.log(`Received ${signal}. Shutting down gracefully...`);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
