import http from 'http';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createApp } from '../app';
import { prisma } from '../config/prisma';
import { askMatchService } from '../modules/ai/askMatchService';
import { commentaryQueue } from '../modules/ai/commentaryQueue';
import { commentaryService } from '../modules/ai/commentaryService';
import { GeminiServiceError, type GeminiClient } from '../modules/ai/geminiClient';
import { moderationService } from '../modules/ai/moderationService';
import { matchSimulator } from '../modules/matches/matchSimulator';
import { settleOverPredictions } from '../modules/predictions/predictionService';
import { attachWebSocketServer, type WsHubHandle } from '../realtime/wsServer';
import { signAuthToken } from '../utils/jwt';

const MATCH_PRED = 'day4-test-pred';
const MATCH_CHAT_A = 'day4-test-chat-a';
const MATCH_CHAT_B = 'day4-test-chat-b';
const MATCH_AI = 'day4-test-ai';

function connectWs(baseUrl: string, matchId: string, since?: number): Promise<{ ws: WebSocket; messages: Array<Record<string, unknown>> }> {
  return new Promise((resolve, reject) => {
    const query = since !== undefined ? `?matchId=${matchId}&since=${since}` : `?matchId=${matchId}`;
    const ws = new WebSocket(`${baseUrl.replace('http', 'ws')}/ws${query}`);
    const messages: Array<Record<string, unknown>> = [];
    ws.on('message', (data) => {
      try {
        messages.push(JSON.parse(String(data)) as Record<string, unknown>);
      } catch {
        // ignore
      }
    });
    ws.once('open', () => resolve({ ws, messages }));
    ws.once('error', reject);
  });
}

async function waitFor(predicate: () => boolean, timeoutMs = 4000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('Timed out waiting for condition');
    }
    await new Promise((r) => setTimeout(r, 25));
  }
}

describe('Day 4 integration tests (Predictions, Leaderboard, Chat, Rate Limit, AI)', () => {
  const app = createApp();
  let server: http.Server;
  let wsHub: WsHubHandle;
  let baseUrl: string;

  let fan1: { id: string; token: string };
  let fan2: { id: string; token: string };
  let fan3: { id: string; token: string };

  beforeAll(async () => {
    await prisma.match.deleteMany({
      where: { id: { in: [MATCH_PRED, MATCH_CHAT_A, MATCH_CHAT_B, MATCH_AI] } },
    });
    await prisma.user.deleteMany({
      where: { email: { in: ['d4-fan1@test.local', 'd4-fan2@test.local', 'd4-fan3@test.local'] } },
    });

    const u1 = await prisma.user.create({
      data: { name: 'Fan Alpha', email: 'd4-fan1@test.local', passwordHash: 'x', role: 'FAN' },
    });
    const u2 = await prisma.user.create({
      data: { name: 'Fan Beta', email: 'd4-fan2@test.local', passwordHash: 'x', role: 'FAN' },
    });
    const u3 = await prisma.user.create({
      data: { name: 'Fan Gamma', email: 'd4-fan3@test.local', passwordHash: 'x', role: 'FAN' },
    });

    fan1 = { id: u1.id, token: signAuthToken({ sub: u1.id, email: u1.email, role: 'FAN' }) };
    fan2 = { id: u2.id, token: signAuthToken({ sub: u2.id, email: u2.email, role: 'FAN' }) };
    fan3 = { id: u3.id, token: signAuthToken({ sub: u3.id, email: u3.email, role: 'FAN' }) };

    for (const id of [MATCH_PRED, MATCH_CHAT_A, MATCH_CHAT_B, MATCH_AI]) {
      await prisma.match.create({
        data: {
          id,
          title: `Match ${id}`,
          teamA: 'India',
          teamB: 'Australia',
          venue: 'Test Ground',
          scheduledAt: new Date(),
          status: 'LIVE',
          overs: 5,
          currentInnings: 1,
          innings: {
            create: {
              inningsNumber: 1,
              battingTeam: 'India',
              bowlingTeam: 'Australia',
            },
          },
        },
      });
    }

    server = http.createServer(app);
    wsHub = attachWebSocketServer(server, { path: '/ws', heartbeatIntervalMs: 60_000 });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  beforeEach(() => {
    commentaryQueue.setRetryBaseDelayMs(0);
    commentaryQueue.setEnabledOverride(false);
    commentaryService.resetClient();
    moderationService.resetClient();
    askMatchService.resetClient();
  });

  afterAll(async () => {
    commentaryQueue.clearPending();
    commentaryQueue.setEnabledOverride(null);
    matchSimulator.stopAll();
    await wsHub.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.match.deleteMany({
      where: { id: { in: [MATCH_PRED, MATCH_CHAT_A, MATCH_CHAT_B, MATCH_AI] } },
    });
    await prisma.user.deleteMany({
      where: { email: { in: ['d4-fan1@test.local', 'd4-fan2@test.local', 'd4-fan3@test.local'] } },
    });
    await prisma.$disconnect();
  });

  describe('Predictions & Leaderboard', () => {
    it('validates auth, buckets, locking, concurrency, scoring with extras, idempotency, and leaderboard', async () => {
      const client = await connectWs(baseUrl, MATCH_PRED, 0);

      try {
        // 1. Unauthenticated prediction rejected (401)
        const unauth = await request(app)
          .post(`/api/matches/${MATCH_PRED}/predictions`)
          .send({ innings: 1, over: 1, bucket: '6-10' });
        expect(unauth.status).toBe(401);

        // 2. Invalid bucket rejected (400)
        const badBucket = await request(app)
          .post(`/api/matches/${MATCH_PRED}/predictions`)
          .set('Authorization', `Bearer ${fan1.token}`)
          .send({ innings: 1, over: 1, bucket: '1-5' });
        expect(badBucket.status).toBe(400);

        // 3. Before over 1 starts, predictions for over 1 succeed (with exact fields)
        const p1 = await request(app)
          .post(`/api/matches/${MATCH_PRED}/predictions`)
          .set('Authorization', `Bearer ${fan1.token}`)
          .send({ innings: 1, over: 1, bucket: '11+' });
        expect(p1.status).toBe(201);
        expect(p1.body.prediction.bucket).toBe('11+');
        expect(p1.body.prediction.status).toBe('OPEN');

        // 4. Duplicate prediction rejected (409)
        const dup = await request(app)
          .post(`/api/matches/${MATCH_PRED}/predictions`)
          .set('Authorization', `Bearer ${fan1.token}`)
          .send({ innings: 1, over: 1, bucket: '0-5' });
        expect(dup.status).toBe(409);

        // 5. Concurrent duplicate requests for fan2 -> exactly ONE succeeds (201), rest fail (409)
        const burst = await Promise.all(
          Array.from({ length: 5 }, () =>
            request(app)
              .post(`/api/matches/${MATCH_PRED}/predictions`)
              .set('Authorization', `Bearer ${fan2.token}`)
              .send({ innings: 1, over: 1, bucket: '6-10' }),
          ),
        );
        expect(burst.filter((r) => r.status === 201)).toHaveLength(1);
        expect(burst.filter((r) => r.status === 409)).toHaveLength(4);

        // fan3 predicts opposite bucket '0-5'
        const p3 = await request(app)
          .post(`/api/matches/${MATCH_PRED}/predictions`)
          .set('Authorization', `Bearer ${fan3.token}`)
          .send({ innings: 1, over: 1, bucket: '0-5' });
        expect(p3.status).toBe(201);

        // Check WS prediction_submitted event arrived
        await waitFor(() => client.messages.some((m) => m.type === 'prediction_submitted'));

        // Simulate over 1 with extras: 4 + 4 + 1(wide) + 2(no-ball+1) + 0 + 0 + 0 + 0 = 11 runs (bucket '11+')
        const firstBall = await matchSimulator.simulateNextBall(MATCH_PRED, {
          forcedOutcome: { runs: 4, extras: 0, extraType: null, isLegal: true, wicket: false, dismissalType: null, commentary: 'Four' },
        });

        // 6. Once over 1 has started, new prediction for over 1 is rejected (409)
        const lockedAttempt = await request(app)
          .post(`/api/matches/${MATCH_PRED}/predictions`)
          .set('Authorization', `Bearer ${fan1.token}`)
          .send({ innings: 1, over: 1, bucket: '0-5' });
        expect(lockedAttempt.status).toBe(409);

        // WS received prediction_locked
        await waitFor(() => client.messages.some((m) => m.type === 'prediction_locked'));

        // Remaining deliveries in over 1 (including WIDE and NO_BALL extras)
        await matchSimulator.simulateNextBall(MATCH_PRED, {
          forcedOutcome: { runs: 4, extras: 0, extraType: null, isLegal: true, wicket: false, dismissalType: null, commentary: 'Four' },
        });
        await matchSimulator.simulateNextBall(MATCH_PRED, {
          forcedOutcome: { runs: 0, extras: 1, extraType: 'WIDE', isLegal: false, wicket: false, dismissalType: null, commentary: 'Wide' },
        });
        await matchSimulator.simulateNextBall(MATCH_PRED, {
          forcedOutcome: { runs: 1, extras: 1, extraType: 'NO_BALL', isLegal: false, wicket: false, dismissalType: null, commentary: 'No ball' },
        });
        for (let i = 0; i < 4; i++) {
          await matchSimulator.simulateNextBall(MATCH_PRED, {
            forcedOutcome: { runs: 0, extras: 0, extraType: null, isLegal: true, wicket: false, dismissalType: null, commentary: 'Dot' },
          });
        }

        // Wait for automatic settlement + leaderboard_update WS event
        await waitFor(() => client.messages.some((m) => m.type === 'prediction_settled'));
        await waitFor(() => client.messages.some((m) => m.type === 'leaderboard_update'));

        // Idempotency check: re-running settlement returns null and never double-awards points
        const secondSettle = await settleOverPredictions(MATCH_PRED, firstBall.inningsId, 1, 1);
        expect(secondSettle).toBeNull();

        // Check exact/adjacent/incorrect scoring on leaderboard (11 runs incl extras -> '11+')
        const lbRes = await request(app).get(`/api/matches/${MATCH_PRED}/leaderboard`);
        expect(lbRes.status).toBe(200);
        const lb = lbRes.body.leaderboard as Array<{
          rank: number;
          name: string;
          totalPoints: number;
          correctPredictions: number;
          totalPredictions: number;
          accuracy: number;
        }>;
        expect(lb).toHaveLength(3);
        expect(lb[0]).toMatchObject({ rank: 1, name: 'Fan Alpha', totalPoints: 10, correctPredictions: 1, totalPredictions: 1, accuracy: 100 });
        expect(lb[1]).toMatchObject({ rank: 2, name: 'Fan Beta', totalPoints: 3, correctPredictions: 0, totalPredictions: 1, accuracy: 0 });
        expect(lb[2]).toMatchObject({ rank: 3, name: 'Fan Gamma', totalPoints: 0, correctPredictions: 0, totalPredictions: 1, accuracy: 0 });
      } finally {
        client.ws.close();
      }
    });
  });

  describe('Fan Chat, Rate Limiting & Moderation', () => {
    it('enforces auth, persistence, WS broadcast, match isolation, 422 moderation, 503 fail-closed, and 5/10s rate limit', async () => {
      const wsA = await connectWs(baseUrl, MATCH_CHAT_A, 0);
      const wsB = await connectWs(baseUrl, MATCH_CHAT_B, 0);

      try {
        // Unauthenticated rejected (401)
        const unauth = await request(app)
          .post(`/api/matches/${MATCH_CHAT_A}/chat`)
          .send({ text: 'Hello!' });
        expect(unauth.status).toBe(401);

        // Mock Gemini moderation: reject text containing "BADWORD", allow everything else
        const mockMod: GeminiClient = {
          isConfigured: () => true,
          generateText: async ({ prompt }) => {
            if (prompt.includes('BADWORD')) {
              return JSON.stringify({ allowed: false, reason: 'Abusive language' });
            }
            return JSON.stringify({ allowed: true, reason: 'Clean cricket banter' });
          },
        };
        moderationService.setClient(mockMod);

        // Moderation provider failure -> 503 fail closed (not stored, not broadcast)
        moderationService.setClient({
          isConfigured: () => true,
          generateText: async () => {
            throw new GeminiServiceError('AI_TIMEOUT', 'Moderation timeout', true);
          },
        });
        const failRes = await request(app)
          .post(`/api/matches/${MATCH_CHAT_A}/chat`)
          .set('Authorization', `Bearer ${fan1.token}`)
          .send({ text: 'Should fail closed' });
        expect(failRes.status).toBe(503);

        // Switch back to working mock
        moderationService.setClient(mockMod);

        // Abusive message -> EXACTLY 422, not stored, not broadcast
        const badRes = await request(app)
          .post(`/api/matches/${MATCH_CHAT_A}/chat`)
          .set('Authorization', `Bearer ${fan1.token}`)
          .send({ text: 'You are a BADWORD' });
        expect(badRes.status).toBe(422);
        expect(badRes.body.error).toMatch(/moderation/i);

        // Rate limit check for fan1: already 2 attempts recorded (1 fail-closed + 1 rejected 422).
        // Send 3 more valid messages -> accepted (total 5/10s).
        for (let i = 1; i <= 3; i++) {
          const ok = await request(app)
            .post(`/api/matches/${MATCH_CHAT_A}/chat`)
            .set('Authorization', `Bearer ${fan1.token}`)
            .send({ text: `Great shot #${i}!` });
          expect(ok.status).toBe(201);
        }

        // 6th message within 10s -> 429
        const sixth = await request(app)
          .post(`/api/matches/${MATCH_CHAT_A}/chat`)
          .set('Authorization', `Bearer ${fan1.token}`)
          .send({ text: 'Too fast!' });
        expect(sixth.status).toBe(429);

        // Concurrent rate-limit burst for fan2: 8 simultaneous requests -> exactly 5 accepted, 3 rejected (429)
        const burst = await Promise.all(
          Array.from({ length: 8 }, (_, idx) =>
            request(app)
              .post(`/api/matches/${MATCH_CHAT_B}/chat`)
              .set('Authorization', `Bearer ${fan2.token}`)
              .send({ text: `Burst message ${idx}` }),
          ),
        );
        expect(burst.filter((r) => r.status === 201)).toHaveLength(5);
        expect(burst.filter((r) => r.status === 429)).toHaveLength(3);

        // Wait for WS broadcast & confirm match isolation + rejected message NEVER broadcast
        await waitFor(() => wsA.messages.filter((m) => m.type === 'chat_message').length === 3);
        await waitFor(() => wsB.messages.filter((m) => m.type === 'chat_message').length === 5);

        const chatTextsA = wsA.messages
          .filter((m) => m.type === 'chat_message')
          .map((m) => (m.message as { text: string }).text);
        expect(chatTextsA.some((t) => t.includes('BADWORD'))).toBe(false);
        expect(chatTextsA.some((t) => t.includes('Should fail closed'))).toBe(false);
        expect(chatTextsA.some((t) => t.includes('Burst message'))).toBe(false);

        // Confirm DB persistence
        const histA = await request(app).get(`/api/matches/${MATCH_CHAT_A}/chat`);
        expect(histA.status).toBe(200);
        expect(histA.body.messages).toHaveLength(3);
      } finally {
        wsA.ws.close();
        wsB.ws.close();
      }
    });
  });

  describe('AI Commentary & Ask the Match (grounded)', () => {
    it('broadcasts ball immediately without waiting for AI commentary, persists commentary once, and survives AI failure', async () => {
      const client = await connectWs(baseUrl, MATCH_AI, 0);
      commentaryQueue.setEnabledOverride(true);

      try {
        // Delayed mock commentary (120ms) proves ball event is NEVER delayed by AI call
        let callCount = 0;
        commentaryService.setClient({
          isConfigured: () => true,
          generateText: async () => {
            callCount += 1;
            await new Promise((r) => setTimeout(r, 120));
            return 'FOUR! A crisp drive races through the covers.';
          },
        });

        const t0 = Date.now();
        const ball1 = await matchSimulator.simulateNextBall(MATCH_AI, {
          forcedOutcome: { runs: 4, extras: 0, extraType: null, isLegal: true, wicket: false, dismissalType: null, commentary: 'Four' },
        });
        const emitDuration = Date.now() - t0;
        // Ball simulation returned before the 120ms AI commentary completed.
        expect(emitDuration).toBeLessThan(110);

        await waitFor(() => client.messages.some((m) => m.type === 'commentary' && m.seq === ball1.ball.seq));
        await commentaryQueue.waitForIdle();

        const commEvent = client.messages.find((m) => m.type === 'commentary' && m.seq === ball1.ball.seq);
        expect(commEvent).toMatchObject({
          type: 'commentary',
          seq: ball1.ball.seq,
          matchId: MATCH_AI,
          status: 'GENERATED',
        });

        // Duplicate enqueue must NOT regenerate already-generated commentary
        const callsBefore = callCount;
        commentaryQueue.enqueue({
          ballId: ball1.ball.id,
          matchId: MATCH_AI,
          seq: ball1.ball.seq,
          overNumber: ball1.ball.overNumber,
          ballNumber: ball1.ball.ballNumber,
          isLegal: ball1.ball.isLegal,
          runs: ball1.ball.runs,
          extras: ball1.ball.extras,
          extraType: ball1.ball.extraType,
          wicket: ball1.ball.wicket,
          dismissalType: ball1.ball.dismissalType,
          batsman: ball1.ball.batsman,
          bowler: ball1.ball.bowler,
        });
        await commentaryQueue.waitForIdle();
        expect(callCount).toBe(callsBefore);

        // AI failure must NOT stop the cricket simulator
        commentaryService.setClient({
          isConfigured: () => true,
          generateText: async () => {
            throw new GeminiServiceError('AI_PROVIDER_ERROR', 'Service down', false);
          },
        });
        const ball2 = await matchSimulator.simulateNextBall(MATCH_AI, {
          forcedOutcome: { runs: 6, extras: 0, extraType: null, isLegal: true, wicket: false, dismissalType: null, commentary: 'Six' },
        });
        expect(ball2.ball.seq).toBe(2);
        await commentaryQueue.waitForIdle();

        const failedRecord = await prisma.commentary.findUnique({ where: { ballId: ball2.ball.id } });
        expect(failedRecord?.status).toBe('FAILED');
        expect(failedRecord?.text).toBeNull();

        // Grounded Ask the Match: verifies backend sends DB-computed facts to Gemini
        let sentFacts: Record<string, unknown> = {};
        askMatchService.setClient({
          isConfigured: () => true,
          generateText: async ({ prompt }) => {
            const parsed = JSON.parse(prompt) as { verifiedFacts: Record<string, unknown> };
            sentFacts = parsed.verifiedFacts;
            const top = sentFacts.topScorer as { name: string; runs: number } | undefined;
            return JSON.stringify({
              answer: top ? `${top.name} is the top scorer with ${top.runs} runs.` : 'No data.',
              supported: true,
            });
          },
        });

        const askTop = await request(app)
          .post(`/api/matches/${MATCH_AI}/ask`)
          .send({ question: 'Who is the top scorer?' });
        expect(askTop.status).toBe(200);
        expect(askTop.body.answer).toContain('10 runs'); // 4 + 6 = 10 computed from PostgreSQL!

        // Unsupported question refused without calling Gemini
        askMatchService.setClient({
          isConfigured: () => true,
          generateText: async () => {
            throw new Error('Gemini should NOT be called for unsupported question');
          },
        });
        const askUnsupported = await request(app)
          .post(`/api/matches/${MATCH_AI}/ask`)
          .send({ question: 'What is the weather tomorrow?' });
        expect(askUnsupported.status).toBe(200);
        expect(askUnsupported.body.answer.toLowerCase()).toContain('cannot answer');
      } finally {
        client.ws.close();
      }
    });
  });
});
