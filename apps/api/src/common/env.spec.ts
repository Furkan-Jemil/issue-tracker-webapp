import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateApiEnv } from './env';

const VALID_DEV_ENV = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/issue_tracker',
  BETTER_AUTH_SECRET: 'dev-secret-value',
};

describe('validateApiEnv', () => {
  it('accepts valid development config and applies safe defaults', () => {
    const env = validateApiEnv(VALID_DEV_ENV);
    assert.equal(env.NODE_ENV, 'development');
    assert.equal(env.PORT, 4000);
    assert.equal(env.HOST, '0.0.0.0');
    assert.equal(env.DATABASE_URL, VALID_DEV_ENV.DATABASE_URL);
    assert.equal(env.BETTER_AUTH_SECRET, VALID_DEV_ENV.BETTER_AUTH_SECRET);
  });

  it('rejects missing DATABASE_URL', () => {
    assert.throws(
      () =>
        validateApiEnv({
          BETTER_AUTH_SECRET: 'dev-secret-value',
        }),
      /DATABASE_URL/,
    );
  });

  it('rejects missing or whitespace-only auth secrets', () => {
    assert.throws(
      () =>
        validateApiEnv({
          DATABASE_URL: VALID_DEV_ENV.DATABASE_URL,
          BETTER_AUTH_SECRET: '   ',
        }),
      /BETTER_AUTH_SECRET/,
    );
  });

  it('rejects invalid URLs and non-PostgreSQL DATABASE_URL', () => {
    assert.throws(
      () =>
        validateApiEnv({
          ...VALID_DEV_ENV,
          DATABASE_URL: 'mysql://localhost:3306/db',
          BETTER_AUTH_URL: 'not-a-url',
          ALLOWED_ORIGINS: 'ftp://bad-origin.test',
        }),
      (err: unknown) => {
        const msg = err instanceof Error ? err.message : '';
        return (
          msg.includes('DATABASE_URL') &&
          msg.includes('BETTER_AUTH_URL') &&
          msg.includes('ALLOWED_ORIGINS')
        );
      },
    );
  });

  it('rejects invalid numeric PORT values', () => {
    for (const badPort of ['0', '70000', 'abc', '4000.5']) {
      assert.throws(
        () => validateApiEnv({ ...VALID_DEV_ENV, PORT: badPort }),
        /PORT/,
      );
    }
  });

  it('enforces production secret length and BETTER_AUTH_URL without leaking secret values', () => {
    const shortSecret = 'short-secret-DO-NOT-LEAK';
    assert.throws(
      () =>
        validateApiEnv({
          NODE_ENV: 'production',
          DATABASE_URL: 'postgresql://user:supersecretpass@db:5432/prod',
          BETTER_AUTH_SECRET: shortSecret,
        }),
      (err: unknown) => {
        const msg = err instanceof Error ? err.message : '';
        return (
          msg.includes('BETTER_AUTH_SECRET') &&
          msg.includes('BETTER_AUTH_URL') &&
          !msg.includes(shortSecret) &&
          !msg.includes('supersecretpass')
        );
      },
    );
  });

  it('accepts valid production config and legacy secret alias', () => {
    const env = validateApiEnv({
      NODE_ENV: 'production',
      PORT: '8080',
      DATABASE_URL: 'postgresql://user:pass@db.example.com:5432/prod',
      AUTH_SECRET: 'a-very-long-production-secret-at-least-32-chars',
      BETTER_AUTH_URL: 'https://api.example.com',
      ALLOWED_ORIGINS: 'https://app.example.com, https://admin.example.com',
    });
    assert.equal(env.PORT, 8080);
    assert.equal(env.BETTER_AUTH_URL, 'https://api.example.com');
  });

  it('treats empty optional URLs and tokens as undefined', () => {
    const env = validateApiEnv({
      ...VALID_DEV_ENV,
      BETTER_AUTH_URL: '',
      BLOB_READ_WRITE_TOKEN: '   ',
      ALLOWED_ORIGINS: '',
    });
    assert.equal(env.BETTER_AUTH_URL, undefined);
    assert.equal(env.BLOB_READ_WRITE_TOKEN, undefined);
    assert.equal(env.ALLOWED_ORIGINS, undefined);
  });
});
