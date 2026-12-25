import 'reflect-metadata';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Response } from 'express';
import { HealthController } from './health.controller';
import type { PrismaService } from '../../common/prisma/prisma.service';

function createMockResponse() {
  let statusCode = 200;
  const res = {
    status(code: number) {
      statusCode = code;
      return res;
    },
  } as unknown as Response;
  return { res, getStatus: () => statusCode };
}

describe('HealthController.dbCheck', () => {
  it('runs SELECT 1 and never calls $connect or $disconnect on the shared client', async () => {
    let queryCount = 0;
    let connectCount = 0;
    let disconnectCount = 0;

    const fakePrisma = {
      client: {
        $queryRaw: async () => {
          queryCount += 1;
          return [{ '?column?': 1 }];
        },
        $connect: async () => {
          connectCount += 1;
        },
        $disconnect: async () => {
          disconnectCount += 1;
        },
      },
    } as unknown as PrismaService;

    const controller = new HealthController(fakePrisma);
    const { res, getStatus } = createMockResponse();

    const body = await controller.dbCheck(res);
    assert.deepEqual(body, { db: 'ok' });
    assert.equal(getStatus(), 200);
    assert.equal(queryCount, 1);
    assert.equal(connectCount, 0);
    assert.equal(disconnectCount, 0);
  });

  it('returns 500 with a sanitized error message without leaking DB credentials', async () => {
    const fakePrisma = {
      client: {
        $queryRaw: async () => {
          throw new Error(
            'connect ECONNREFUSED postgresql://secretuser:secretpass@db.internal:5432/prod',
          );
        },
        $disconnect: async () => {
          throw new Error('should never be called');
        },
      },
    } as unknown as PrismaService;

    const origError = console.error;
    console.error = () => {};
    try {
      const controller = new HealthController(fakePrisma);
      const { res, getStatus } = createMockResponse();

      const body = await controller.dbCheck(res);
      assert.equal(getStatus(), 500);
      assert.deepEqual(body, {
        db: 'error',
        message: 'Database connectivity check failed',
      });
      assert.equal(JSON.stringify(body).includes('secretpass'), false);
      assert.equal(JSON.stringify(body).includes('db.internal'), false);
    } finally {
      console.error = origError;
    }
  });
});
