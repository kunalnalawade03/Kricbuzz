import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPassword, verifyPassword } from '../utils/password';
import { signAuthToken, verifyAuthToken } from '../utils/jwt';

interface MockUserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  role: 'FAN' | 'ADMIN';
  createdAt: Date;
  updatedAt: Date;
}

const inMemoryUsers = new Map<string, MockUserRecord>();
let nextId = 1;

function pickSelectedFields(
  user: MockUserRecord,
  select?: Record<string, boolean>,
): Record<string, unknown> {
  if (!select) return { ...user };
  const result: Record<string, unknown> = {};
  for (const [key, enabled] of Object.entries(select)) {
    if (enabled && key in user) {
      result[key] = user[key as keyof MockUserRecord];
    }
  }
  return result;
}

vi.mock('../config/prisma', () => ({
  prisma: {
    user: {
      findUnique: vi.fn(
        async ({
          where,
          select,
        }: {
          where: { email?: string; id?: string };
          select?: Record<string, boolean>;
        }) => {
          const found = where.email
            ? [...inMemoryUsers.values()].find((u) => u.email === where.email)
            : where.id
              ? inMemoryUsers.get(where.id)
              : undefined;
          return found ? pickSelectedFields(found, select) : null;
        },
      ),
      create: vi.fn(
        async ({
          data,
          select,
        }: {
          data: { name: string; email: string; passwordHash: string; role: 'FAN' | 'ADMIN' };
          select?: Record<string, boolean>;
        }) => {
          const now = new Date();
          const record: MockUserRecord = {
            id: `user-${nextId++}`,
            name: data.name,
            email: data.email,
            passwordHash: data.passwordHash,
            role: data.role,
            createdAt: now,
            updatedAt: now,
          };
          inMemoryUsers.set(record.id, record);
          return pickSelectedFields(record, select);
        },
      ),
    },
    $disconnect: vi.fn(async () => undefined),
  },
}));

import { createApp } from '../app';

const app = createApp();

describe('Authentication utilities', () => {
  it('hashes and verifies passwords with bcrypt', async () => {
    const plain = 'Cricket@2026';
    const hash = await hashPassword(plain);

    expect(hash).not.toBe(plain);
    expect(hash.startsWith('$2')).toBe(true);
    expect(await verifyPassword(plain, hash)).toBe(true);
    expect(await verifyPassword('WrongPassword', hash)).toBe(false);
  });

  it('signs and verifies JWT payloads', () => {
    const token = signAuthToken({
      sub: 'user-123',
      email: 'fan@krikbuzz.live',
      role: 'FAN',
    });

    const decoded = verifyAuthToken(token);
    expect(decoded).toEqual({
      sub: 'user-123',
      email: 'fan@krikbuzz.live',
      role: 'FAN',
    });
    expect(() => verifyAuthToken(`${token}tampered`)).toThrow();
  });
});

describe('Authentication & Authorization API (Prisma mocked)', () => {
  beforeEach(() => {
    inMemoryUsers.clear();
    nextId = 1;
  });

  it('POST /api/auth/signup creates a FAN user, hashes password, and ignores client role', async () => {
    const res = await request(app).post('/api/auth/signup').send({
      name: 'Virat Fan',
      email: 'Fan@Krikbuzz.Live',
      password: 'StrongPassword123',
      role: 'ADMIN',
    });

    expect(res.status).toBe(201);
    expect(res.body.token).toBeTypeOf('string');
    expect(res.body.user).toMatchObject({
      name: 'Virat Fan',
      email: 'fan@krikbuzz.live',
      role: 'FAN',
    });
    expect(res.body.user.passwordHash).toBeUndefined();

    const stored = [...inMemoryUsers.values()][0];
    expect(stored.passwordHash).not.toBe('StrongPassword123');
    expect(stored.passwordHash.startsWith('$2')).toBe(true);
  });

  it('POST /api/auth/signup rejects invalid payloads with 400', async () => {
    const res = await request(app).post('/api/auth/signup').send({
      name: 'A',
      email: 'not-an-email',
      password: 'short',
    });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  it('POST /api/auth/signup returns 409 for duplicate email', async () => {
    await request(app).post('/api/auth/signup').send({
      name: 'First User',
      email: 'dupe@krikbuzz.live',
      password: 'StrongPassword123',
    });

    const res = await request(app).post('/api/auth/signup').send({
      name: 'Second User',
      email: 'DUPE@krikbuzz.live',
      password: 'AnotherPassword123',
    });

    expect(res.status).toBe(409);
    expect(res.body.code).toBe('EMAIL_EXISTS');
  });

  it('POST /api/auth/login succeeds with valid credentials and rejects invalid ones', async () => {
    await request(app).post('/api/auth/signup').send({
      name: 'Login User',
      email: 'login@krikbuzz.live',
      password: 'CorrectPassword123',
    });

    const validRes = await request(app).post('/api/auth/login').send({
      email: 'login@krikbuzz.live',
      password: 'CorrectPassword123',
    });
    expect(validRes.status).toBe(200);
    expect(validRes.body.token).toBeTypeOf('string');
    expect(validRes.body.user.passwordHash).toBeUndefined();

    const wrongPassRes = await request(app).post('/api/auth/login').send({
      email: 'login@krikbuzz.live',
      password: 'WrongPassword123',
    });
    expect(wrongPassRes.status).toBe(401);

    const unknownUserRes = await request(app).post('/api/auth/login').send({
      email: 'nobody@krikbuzz.live',
      password: 'CorrectPassword123',
    });
    expect(unknownUserRes.status).toBe(401);
  });

  it('GET /api/auth/me requires valid JWT and returns current user', async () => {
    const missingRes = await request(app).get('/api/auth/me');
    expect(missingRes.status).toBe(401);

    const badRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', 'Bearer invalid.jwt.token');
    expect(badRes.status).toBe(401);

    const signupRes = await request(app).post('/api/auth/signup').send({
      name: 'Me User',
      email: 'me@krikbuzz.live',
      password: 'StrongPassword123',
    });

    const okRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${signupRes.body.token}`);
    expect(okRes.status).toBe(200);
    expect(okRes.body.user).toMatchObject({
      email: 'me@krikbuzz.live',
      role: 'FAN',
    });
    expect(okRes.body.user.passwordHash).toBeUndefined();
  });

  it('enforces server-side FAN vs ADMIN role authorization', async () => {
    const fanToken = signAuthToken({
      sub: 'fan-1',
      email: 'fan@krikbuzz.live',
      role: 'FAN',
    });
    const adminToken = signAuthToken({
      sub: 'admin-1',
      email: 'admin@krikbuzz.live',
      role: 'ADMIN',
    });

    const noAuth = await request(app).get('/api/auth/admin/verify');
    expect(noAuth.status).toBe(401);

    const fanAttempt = await request(app)
      .get('/api/auth/admin/verify')
      .set('Authorization', `Bearer ${fanToken}`);
    expect(fanAttempt.status).toBe(403);
    expect(fanAttempt.body.code).toBe('FORBIDDEN');

    const adminAttempt = await request(app)
      .get('/api/auth/admin/verify')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminAttempt.status).toBe(200);
    expect(adminAttempt.body).toEqual({
      authorized: true,
      userId: 'admin-1',
      role: 'ADMIN',
    });

    // Admin-protected future route also rejects FAN with 403 before 501
    const fanCreateMatch = await request(app)
      .post('/api/matches')
      .set('Authorization', `Bearer ${fanToken}`)
      .send({});
    expect(fanCreateMatch.status).toBe(403);
  });
});
