import 'reflect-metadata';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { HttpException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SELF_DECLARED_DEPS_METADATA } from '@nestjs/common/constants';
import { PoliciesGuard } from './policies.guard';
import { CaslAbilityFactory } from './casl-ability.factory';
import { CheckPolicies } from './check-policies.decorator';

function createContext(
  handler: (...args: any[]) => any,
  controller: new (...args: any[]) => any,
  user?: { id: string; role: 'USER' | 'TESTER' | 'ADMIN' },
): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => controller,
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

@CheckPolicies((ability) => ability.can('delete', 'Issue'))
class AdminOnlyController {
  inheritedAction() {}

  @CheckPolicies((ability) => ability.can('read', 'Issue'))
  overriddenAction() {}
}

class OpenController {
  unprotectedAction() {}
}

describe('PoliciesGuard', () => {
  it('declares explicit @Inject tokens independent of design:paramtypes', () => {
    const deps: Array<{ index: number; param: unknown }> =
      Reflect.getMetadata(SELF_DECLARED_DEPS_METADATA, PoliciesGuard) ?? [];

    assert.equal(deps.length, 2);
    const byIndex = new Map(deps.map((entry) => [entry.index, entry.param]));
    assert.equal(byIndex.get(0), Reflector);
    assert.equal(byIndex.get(1), CaslAbilityFactory);
  });

  it('allows requests when neither handler nor controller has @CheckPolicies', async () => {
    const guard = new PoliciesGuard(new Reflector(), new CaslAbilityFactory());
    const allowed = await guard.canActivate(
      createContext(OpenController.prototype.unprotectedAction, OpenController),
    );
    assert.equal(allowed, true);
  });

  it('enforces controller-level @CheckPolicies when handler has none', async () => {
    const guard = new PoliciesGuard(new Reflector(), new CaslAbilityFactory());

    await assert.rejects(
      () =>
        guard.canActivate(
          createContext(
            AdminOnlyController.prototype.inheritedAction,
            AdminOnlyController,
          ),
        ),
      (err: unknown) =>
        err instanceof HttpException &&
        err.getStatus() === 401 &&
        (err.getResponse() as { error: string }).error === 'Unauthorized',
    );

    await assert.rejects(
      () =>
        guard.canActivate(
          createContext(
            AdminOnlyController.prototype.inheritedAction,
            AdminOnlyController,
            { id: 'u-1', role: 'USER' },
          ),
        ),
      (err: unknown) =>
        err instanceof HttpException &&
        err.getStatus() === 403 &&
        (err.getResponse() as { error: string }).error === 'Forbidden',
    );

    const adminAllowed = await guard.canActivate(
      createContext(
        AdminOnlyController.prototype.inheritedAction,
        AdminOnlyController,
        { id: 'a-1', role: 'ADMIN' },
      ),
    );
    assert.equal(adminAllowed, true);
  });

  it('prefers handler-level @CheckPolicies over controller-level metadata', async () => {
    const guard = new PoliciesGuard(new Reflector(), new CaslAbilityFactory());
    const allowed = await guard.canActivate(
      createContext(
        AdminOnlyController.prototype.overriddenAction,
        AdminOnlyController,
        { id: 'u-1', role: 'USER' },
      ),
    );
    assert.equal(allowed, true);
  });
});
