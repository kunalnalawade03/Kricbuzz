process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://krikbuzz:krikbuzz_dev_password@localhost:5432/krikbuzz_live?schema=public';
process.env.JWT_SECRET =
  process.env.JWT_SECRET ?? 'test-jwt-secret-key-for-automated-tests-only';
process.env.JWT_EXPIRES_IN = '1h';
process.env.BCRYPT_SALT_ROUNDS = '4';
process.env.CORS_ORIGIN = 'http://localhost:5173';
