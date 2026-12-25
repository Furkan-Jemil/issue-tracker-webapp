import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import bcrypt from "bcryptjs";
import type { Role } from "@prisma/client";
import { runCreateAdminUser } from "./create-admin-user";
import { runSeedEverything } from "./seed-everything";
import { runSeedTestIssues } from "./seed-test-issues";
import { runSeedTestUsers } from "./seed-test-users";
import {
  assertNotProduction,
  DEFAULT_CASL_PERMISSION_RULES,
  ensureSeedIssue,
  ensureSeedUser,
  type SeedPrismaClient,
} from "./seed-lib";

interface MockStore {
  users: Array<{ id: string; name: string; email: string; password: string; role: Role }>;
  accounts: Array<{ userId: string; accountId: string; providerId: string; password: string }>;
  issues: Array<{ id: string; title: string; description: string; createdBy: string; status: string }>;
  attachments: Array<{ id: string; issueId: string; filename: string }>;
  screenshots: Array<{ id: string; issueId: string; filename: string }>;
  permissions: Array<{ role: Role; action: string; subject: string; inverted: boolean }>;
  operationLog: string[];
}

function createMockPrisma(initial?: Partial<MockStore>): {
  prisma: SeedPrismaClient;
  store: MockStore;
} {
  const store: MockStore = {
    users: [...(initial?.users ?? [])],
    accounts: [...(initial?.accounts ?? [])],
    issues: [...(initial?.issues ?? [])],
    attachments: [...(initial?.attachments ?? [])],
    screenshots: [...(initial?.screenshots ?? [])],
    permissions: [...(initial?.permissions ?? [])],
    operationLog: [],
  };

  let seq = 1;
  const nextId = (prefix: string) => `${prefix}-${seq++}`;

  const client: SeedPrismaClient = {
    user: {
      async findUnique({ where }) {
        const u = store.users.find((x) => x.email === where.email);
        return u ? { id: u.id, email: u.email, role: u.role, name: u.name } : null;
      },
      async create({ data }) {
        store.operationLog.push(`user.create:${data.email}`);
        const u = {
          id: nextId("user"),
          name: data.name,
          email: data.email,
          password: data.password,
          role: data.role,
        };
        store.users.push(u);
        return { id: u.id, email: u.email, role: u.role, name: u.name };
      },
    },
    account: {
      async create({ data }) {
        store.operationLog.push(`account.create:${data.userId}`);
        store.accounts.push({ ...data });
        return data;
      },
    },
    issue: {
      async findFirst({ where }) {
        const i = store.issues.find(
          (x) => x.title === where.title && x.createdBy === where.createdBy,
        );
        return i ? { id: i.id } : null;
      },
      async create({ data }) {
        store.operationLog.push(`issue.create:${data.title}`);
        const i = {
          id: nextId("issue"),
          title: data.title,
          description: data.description,
          createdBy: data.createdBy,
          status: data.status,
        };
        store.issues.push(i);
        return { id: i.id, title: i.title, status: data.status };
      },
    },
    attachment: {
      async findFirst({ where }) {
        const a = store.attachments.find(
          (x) => x.issueId === where.issueId && x.filename === where.filename,
        );
        return a ? { id: a.id } : null;
      },
      async create({ data }) {
        store.operationLog.push(`attachment.create:${data.issueId}`);
        const a = { id: nextId("att"), issueId: data.issueId, filename: data.filename };
        store.attachments.push(a);
        return a;
      },
    },
    screenshot: {
      async findFirst({ where }) {
        const s = store.screenshots.find(
          (x) => x.issueId === where.issueId && x.filename === where.filename,
        );
        return s ? { id: s.id } : null;
      },
      async create({ data }) {
        store.operationLog.push(`screenshot.create:${data.issueId}`);
        const s = { id: nextId("scr"), issueId: data.issueId, filename: data.filename };
        store.screenshots.push(s);
        return s;
      },
    },
    permission: {
      async upsert({ where, update, create }) {
        const key = where.role_action_subject;
        const existing = store.permissions.find(
          (p) =>
            p.role === key.role &&
            p.action === key.action &&
            p.subject === key.subject,
        );
        if (existing) {
          existing.inverted = update.inverted;
          return existing;
        }
        const created = { ...create };
        store.permissions.push(created);
        return created;
      },
    },
    async $transaction<T>(fn: (tx: SeedPrismaClient) => Promise<T>): Promise<T> {
      return fn(client);
    },
  };

  return { prisma: client, store };
}

test("production guard refuses NODE_ENV=production on all entry points", async () => {
  const { prisma } = createMockPrisma();
  const prodEnv = {
    NODE_ENV: "production",
    ADMIN_EMAIL: "admin@example.com",
    ADMIN_PASSWORD: "SuperStrongPassword123!",
    SEED_TEST_PASSWORD: "DevTestPassword123!",
  };

  assert.throws(() => assertNotProduction(prodEnv), /NODE_ENV=production/);
  await assert.rejects(() => runCreateAdminUser(prisma, prodEnv), /NODE_ENV=production/);
  await assert.rejects(() => runSeedTestUsers(prisma, prodEnv), /NODE_ENV=production/);
  await assert.rejects(() => runSeedTestIssues(prisma, prodEnv), /NODE_ENV=production/);
  await assert.rejects(() => runSeedEverything(prisma, prodEnv), /NODE_ENV=production/);
});

test("CLI entry point refuses NODE_ENV=production before connecting to DB", () => {
  const scriptPath = path.resolve(__dirname, "seed-everything.ts");
  assert.throws(
    () =>
      execFileSync(process.execPath, ["--import", "tsx", scriptPath], {
        env: { ...process.env, NODE_ENV: "production", DATABASE_URL: "" },
        stdio: "pipe",
      }),
    (err: unknown) => {
      const e = err as { status?: number; stderr?: Buffer };
      assert.notEqual(e.status, 0);
      assert.match(e.stderr?.toString() ?? "", /NODE_ENV=production/);
      return true;
    },
  );
});

test("missing or weak env vars fail safely without leaking secrets", async () => {
  const { prisma } = createMockPrisma();

  await assert.rejects(
    () => runCreateAdminUser(prisma, { NODE_ENV: "development" }),
    /ADMIN_EMAIL/,
  );

  await assert.rejects(
    () =>
      runCreateAdminUser(prisma, {
        NODE_ENV: "development",
        ADMIN_EMAIL: "admin@example.com",
      }),
    /ADMIN_PASSWORD/,
  );

  const weakSecret = "short1";
  await assert.rejects(
    () =>
      runCreateAdminUser(prisma, {
        NODE_ENV: "development",
        ADMIN_EMAIL: "admin@example.com",
        ADMIN_PASSWORD: weakSecret,
      }),
    (err: Error) => {
      assert.match(err.message, /ADMIN_PASSWORD must be at least 8 characters/);
      assert.equal(err.message.includes(weakSecret), false);
      return true;
    },
  );

  await assert.rejects(
    () =>
      runSeedEverything(prisma, {
        NODE_ENV: "development",
        ADMIN_EMAIL: "admin@example.com",
        ADMIN_PASSWORD: "ValidAdminPassword123!",
      }),
    /SEED_TEST_PASSWORD/,
  );
});

test("runSeedEverything is idempotent and preserves existing records and privileges", async () => {
  const preExistingHash = await bcrypt.hash("ExistingUserSecret123!", 10);
  const { prisma, store } = createMockPrisma({
    users: [
      {
        id: "existing-user-1",
        name: "Existing Non-Admin",
        email: "admin@example.com",
        password: preExistingHash,
        role: "USER",
      },
    ],
  });

  const env = {
    NODE_ENV: "development",
    ADMIN_EMAIL: "admin@example.com",
    ADMIN_PASSWORD: "NewAttemptedPassword123!",
    ADMIN_NAME: "Should Not Overwrite",
    SEED_TEST_PASSWORD: "DevOnlyTestPassword123!",
  };

  const first = await runSeedEverything(prisma, env);
  assert.equal(first.usersCount, 8);
  assert.equal(first.issuesCreated, 12);
  assert.equal(first.issuesPreserved, 0);
  assert.equal(first.permissionsCount, DEFAULT_CASL_PERMISSION_RULES.length);

  // Existing account must NOT be promoted or have password overwritten
  const preserved = store.users.find((u) => u.email === "admin@example.com");
  assert.ok(preserved);
  assert.equal(preserved.role, "USER");
  assert.equal(preserved.password, preExistingHash);

  // Newly created users use bcrypt hashes
  const tester1 = store.users.find((u) => u.email === "tester1@ethiotelecom.test");
  assert.ok(tester1);
  assert.match(tester1.password, /^\$2[aby]\$/);
  assert.equal(await bcrypt.compare(env.SEED_TEST_PASSWORD, tester1.password), true);

  // Second run creates zero duplicates
  const second = await runSeedEverything(prisma, env);
  assert.equal(second.issuesCreated, 0);
  assert.equal(second.issuesPreserved, 12);
  assert.equal(store.users.length, 8);
  assert.equal(store.issues.length, 12);
  assert.equal(store.attachments.length, 12);
  assert.equal(store.screenshots.length, 12);
  assert.equal(store.permissions.length, DEFAULT_CASL_PERMISSION_RULES.length);
});

test("related records are created in valid parent-before-child order", async () => {
  const { prisma, store } = createMockPrisma();
  const env = {
    NODE_ENV: "test",
    ADMIN_EMAIL: "admin@example.com",
    ADMIN_PASSWORD: "AdminPassword123!",
    SEED_TEST_PASSWORD: "TestUserPassword123!",
  };

  await runSeedEverything(prisma, env);

  const firstIssueIdx = store.operationLog.findIndex((op) =>
    op.startsWith("issue.create:"),
  );
  const firstAttachmentIdx = store.operationLog.findIndex((op) =>
    op.startsWith("attachment.create:"),
  );
  const firstScreenshotIdx = store.operationLog.findIndex((op) =>
    op.startsWith("screenshot.create:"),
  );
  const lastUserIdx = store.operationLog
    .map((op, i) => (op.startsWith("user.create:") ? i : -1))
    .filter((i) => i >= 0)
    .pop()!;

  assert.ok(lastUserIdx < firstIssueIdx);
  assert.ok(firstIssueIdx < firstAttachmentIdx);
  assert.ok(firstIssueIdx < firstScreenshotIdx);
});

test("invalid seed input produces clear errors", async () => {
  const { prisma } = createMockPrisma();

  await assert.rejects(
    () =>
      ensureSeedUser(prisma, {
        email: "not-an-email",
        name: "Test",
        password: "Password123!",
        role: "USER",
      }),
    /Invalid seed user email/,
  );

  await assert.rejects(
    () =>
      ensureSeedIssue(prisma, {
        title: "   ",
        description: "Desc",
        type: "BUG",
        priority: "LOW",
        severity: "MINOR",
        status: "OPEN",
        createdBy: "user-1",
      }),
    /title must not be empty/,
  );
});

test("static safety check: seed scripts contain no destructive deletes or hardcoded personal/test passwords", () => {
  const files = [
    "seed-lib.ts",
    "seed-everything.ts",
    "create-admin-user.ts",
    "seed-test-users.ts",
    "seed-test-issues.ts",
  ];

  for (const file of files) {
    const content = fs.readFileSync(path.resolve(__dirname, file), "utf8");
    assert.equal(
      /\.deleteMany\s*\(|\.delete\s*\(|\bTRUNCATE\s+TABLE\b/i.test(content),
      false,
      `${file} contains destructive delete/truncate call`,
    );
    assert.equal(/furkanjemil54@gmail\.com/i.test(content), false, `${file} contains hardcoded personal email`);
    assert.equal(/Tester@2026|User@2026|Admin@2026/.test(content), false, `${file} contains hardcoded password`);
  }
});
