import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { signAuthToken } from '../utils/jwt';

const app = createApp();

describe('Health and API foundation', () => {
  it('GET /api/health returns exact {"status":"ok"}', async () => {
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.text).toBe('{"status":"ok"}');
    expect(res.body).toEqual({ status: 'ok' });
    expect(Object.keys(res.body)).toEqual(['status']);
  });

  it('returns 404 for unknown routes', async () => {
    const res = await request(app).get('/api/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('reserved future routes return 501 without fake data', async () => {
    const matchesRes = await request(app).get('/api/matches');
    expect(matchesRes.status).toBe(501);
    expect(matchesRes.body).toMatchObject({ code: 'NOT_IMPLEMENTED' });

    const teamsRes = await request(app).get('/api/teams');
    expect(teamsRes.status).toBe(501);

    const commentaryRes = await request(app).get('/api/commentary/match-1');
    expect(commentaryRes.status).toBe(501);

    const adminToken = signAuthToken({
      sub: 'admin-id',
      email: 'admin@krikbuzz.live',
      role: 'ADMIN',
    });

    const usersRes = await request(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(usersRes.status).toBe(501);

    const aiRes = await request(app)
      .post('/api/ai/summary/match-1')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(aiRes.status).toBe(501);
  });
});
