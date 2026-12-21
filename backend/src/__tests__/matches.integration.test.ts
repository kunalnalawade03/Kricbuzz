import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { prisma } from '../config/prisma';
import { matchSimulator } from '../modules/matches/matchSimulator';
import { signAuthToken } from '../utils/jwt';

const app = createApp();
const TEST_MATCH_ID = `test-integration-${Date.now()}`;

const fanToken = signAuthToken({
  sub: 'fan-test-id',
  email: 'fan@test.local',
  role: 'FAN',
});

const adminToken = signAuthToken({
  sub: 'admin-test-id',
  email: 'admin@test.local',
  role: 'ADMIN',
});

describe('Matches API & PostgreSQL integration tests', () => {
  beforeAll(async () => {
    await prisma.match.create({
      data: {
        id: TEST_MATCH_ID,
        title: 'Integration Test T20',
        teamA: 'India',
        teamB: 'Australia',
        venue: 'Test Stadium',
        scheduledAt: new Date(),
        status: 'LIVE',
        overs: 20,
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
  });

  afterAll(async () => {
    matchSimulator.stop(TEST_MATCH_ID);
    await prisma.match.deleteMany({ where: { id: TEST_MATCH_ID } });
    await prisma.$disconnect();
  });

  it('13 & 18. persists balls with increasing sequence numbers and resumes cleanly after restart', async () => {
    const first = await matchSimulator.simulateNextBall(TEST_MATCH_ID, {
      continuous: false,
      forcedOutcome: {
        runs: 4,
        extras: 0,
        extraType: null,
        isLegal: true,
        wicket: false,
        dismissalType: null,
        commentary: 'Test four',
      },
    });
    expect(first.ball.seq).toBe(1);
    expect(first.scoreboard.runs).toBe(4);
    expect(first.scoreboard.overs).toBe('0.1');

    // Wide does not increment legal balls or overs.
    const second = await matchSimulator.simulateNextBall(TEST_MATCH_ID, {
      continuous: false,
      forcedOutcome: {
        runs: 0,
        extras: 1,
        extraType: 'WIDE',
        isLegal: false,
        wicket: false,
        dismissalType: null,
        commentary: 'Test wide',
      },
    });
    expect(second.ball.seq).toBe(2);
    expect(second.scoreboard.runs).toBe(5);
    expect(second.scoreboard.legalBalls).toBe(1);
    expect(second.scoreboard.overs).toBe('0.1');

    // Simulate backend restart: stop simulator loops; next delivery must resume from DB max(seq).
    matchSimulator.stop(TEST_MATCH_ID);

    const third = await matchSimulator.simulateNextBall(TEST_MATCH_ID, {
      continuous: false,
      forcedOutcome: {
        runs: 6,
        extras: 0,
        extraType: null,
        isLegal: true,
        wicket: false,
        dismissalType: null,
        commentary: 'Test six after restart',
      },
    });
    expect(third.ball.seq).toBe(3);
    expect(third.scoreboard.runs).toBe(11);
    expect(third.scoreboard.legalBalls).toBe(2);
    expect(third.scoreboard.overs).toBe('0.2');
    expect(third.scoreboard.runRate).toBe(33);
  });

  it('14. prevents duplicate (matchId, seq) at the PostgreSQL constraint level', async () => {
    const innings = await prisma.innings.findUniqueOrThrow({
      where: {
        matchId_inningsNumber: {
          matchId: TEST_MATCH_ID,
          inningsNumber: 1,
        },
      },
    });

    await expect(
      prisma.ball.create({
        data: {
          matchId: TEST_MATCH_ID,
          inningsId: innings.id,
          seq: 1, // duplicate!
          overNumber: 1,
          ballNumber: 1,
          isLegal: true,
          runs: 0,
          extras: 0,
          wicket: false,
          batsman: 'Rohit Sharma',
          bowler: 'Mitchell Starc',
          commentary: 'Duplicate attempt',
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('15. GET /api/matches/:id/balls?since=<seq> returns strictly newer sorted balls', async () => {
    const allRes = await request(app).get(`/api/matches/${TEST_MATCH_ID}/balls?since=0`);
    expect(allRes.status).toBe(200);
    expect(allRes.body.balls.map((b: { seq: number }) => b.seq)).toEqual([1, 2, 3]);
    expect(allRes.body.hasMore).toBe(false);

    const pagedRes = await request(app).get(`/api/matches/${TEST_MATCH_ID}/balls?since=0&limit=2`);
    expect(pagedRes.status).toBe(200);
    expect(pagedRes.body.balls.map((b: { seq: number }) => b.seq)).toEqual([1, 2]);
    expect(pagedRes.body.hasMore).toBe(true);

    const sinceOneRes = await request(app).get(`/api/matches/${TEST_MATCH_ID}/balls?since=1`);
    expect(sinceOneRes.status).toBe(200);
    expect(sinceOneRes.body.balls.map((b: { seq: number }) => b.seq)).toEqual([2, 3]);
    expect(sinceOneRes.body.hasMore).toBe(false);

    const emptyRes = await request(app).get(`/api/matches/${TEST_MATCH_ID}/balls?since=99`);
    expect(emptyRes.status).toBe(200);
    expect(emptyRes.body.balls).toEqual([]);
    expect(emptyRes.body.hasMore).toBe(false);

    const badSinceRes = await request(app).get(`/api/matches/${TEST_MATCH_ID}/balls?since=-1`);
    expect(badSinceRes.status).toBe(400);
  });

  it('GET /api/matches and GET /api/matches/:id return accurate scoreboard from DB', async () => {
    const listRes = await request(app).get('/api/matches');
    expect(listRes.status).toBe(200);
    const found = listRes.body.matches.find((m: { id: string }) => m.id === TEST_MATCH_ID);
    expect(found).toBeDefined();
    expect(found.scoreboard.runs).toBe(11);
    expect(found.scoreboard.overs).toBe('0.2');

    const detailRes = await request(app).get(`/api/matches/${TEST_MATCH_ID}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.match.lastSeq).toBe(3);
    expect(detailRes.body.scoreboard.runs).toBe(11);
    expect(detailRes.body.scoreboard.legalBalls).toBe(2);
    expect(detailRes.body.scoreboard.runRate).toBe(33);
  });

  it('16. returns 404 for invalid match IDs across match endpoints', async () => {
    const missingDetail = await request(app).get('/api/matches/nonexistent-match-xyz');
    expect(missingDetail.status).toBe(404);

    const missingBalls = await request(app).get('/api/matches/nonexistent-match-xyz/balls?since=0');
    expect(missingBalls.status).toBe(404);

    const missingSim = await request(app)
      .post('/api/matches/nonexistent-match-xyz/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'step' });
    expect(missingSim.status).toBe(404);
  });

  it('17. enforces admin-only authorization on POST /api/matches/:id/simulate and prevents duplicate loops', async () => {
    const unauthRes = await request(app)
      .post(`/api/matches/${TEST_MATCH_ID}/simulate`)
      .send({ action: 'step' });
    expect(unauthRes.status).toBe(401);

    const fanRes = await request(app)
      .post(`/api/matches/${TEST_MATCH_ID}/simulate`)
      .set('Authorization', `Bearer ${fanToken}`)
      .send({ action: 'step' });
    expect(fanRes.status).toBe(403);

    const adminStep = await request(app)
      .post(`/api/matches/${TEST_MATCH_ID}/simulate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'step' });
    expect(adminStep.status).toBe(201);
    expect(adminStep.body.ball.seq).toBe(4);

    const startFirst = await request(app)
      .post(`/api/matches/${TEST_MATCH_ID}/simulate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'start' });
    expect(startFirst.status).toBe(200);
    expect(startFirst.body.started).toBe(true);

    const startSecond = await request(app)
      .post(`/api/matches/${TEST_MATCH_ID}/simulate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'start' });
    expect(startSecond.status).toBe(200);
    expect(startSecond.body.started).toBe(false);
    expect(startSecond.body.alreadyRunning).toBe(true);

    const stopRes = await request(app)
      .post(`/api/matches/${TEST_MATCH_ID}/simulate`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'stop' });
    expect(stopRes.status).toBe(200);
    expect(stopRes.body.stopped).toBe(true);
  });
});
