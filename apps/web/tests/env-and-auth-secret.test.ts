import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { jwtVerify } from "jose";
import { getWebAuthSecret, validateWebServerEnv } from "../src/lib/env";
import { createSessionJWT } from "../src/lib/auth/session";

const repoRoot = path.resolve(__dirname, "../../..");

test("validateWebServerEnv accepts valid config and applies safe defaults", () => {
  const env = validateWebServerEnv({
    DATABASE_URL: "postgresql://user:pass@localhost:5432/issue_tracker",
    BETTER_AUTH_SECRET: "dev-secret-value",
    API_PROXY_TARGET: "http://localhost:4000",
  });
  assert.equal(env.NODE_ENV, "development");
  assert.equal(env.API_PROXY_TARGET, "http://localhost:4000");
  assert.equal(env.PORT, 4000);
});

test("validateWebServerEnv rejects missing/invalid fields without leaking secrets", () => {
  const leakySecret = "too-short-NEVER-PRINT";
  assert.throws(
    () =>
      validateWebServerEnv({
        NODE_ENV: "production",
        DATABASE_URL: "http://not-postgres",
        BETTER_AUTH_SECRET: leakySecret,
        API_PROXY_TARGET: "javascript:alert(1)",
        PORT: "99999",
      }),
    (err: unknown) => {
      const msg = err instanceof Error ? err.message : "";
      return (
        msg.includes("DATABASE_URL") &&
        msg.includes("BETTER_AUTH_SECRET") &&
        msg.includes("API_PROXY_TARGET") &&
        msg.includes("PORT") &&
        !msg.includes(leakySecret)
      );
    },
  );
});

test("getWebAuthSecret fails closed when missing or whitespace-only", () => {
  assert.throws(() => getWebAuthSecret({}), /BETTER_AUTH_SECRET/);
  assert.throws(
    () =>
      getWebAuthSecret({
        BETTER_AUTH_SECRET: "   ",
        AUTH_SECRET: "",
        NEXTAUTH_SECRET: "  ",
      }),
    /BETTER_AUTH_SECRET/,
  );
  assert.equal(
    getWebAuthSecret({ AUTH_SECRET: "configured-legacy-secret" }),
    "configured-legacy-secret",
  );
});

test("createSessionJWT fails closed without configured secret and succeeds with one", async () => {
  const saved = {
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
    AUTH_SECRET: process.env.AUTH_SECRET,
    NEXTAUTH_SECRET: process.env.NEXTAUTH_SECRET,
  };
  delete process.env.BETTER_AUTH_SECRET;
  delete process.env.AUTH_SECRET;
  delete process.env.NEXTAUTH_SECRET;

  try {
    await assert.rejects(
      () =>
        createSessionJWT(
          {
            id: "u-1",
            name: "Test",
            email: "test@example.com",
            role: "USER",
          },
          "session-1",
        ),
      /BETTER_AUTH_SECRET/,
    );

    const configured = "test-configured-jwt-secret-at-least-32-chars";
    process.env.BETTER_AUTH_SECRET = configured;
    const token = await createSessionJWT(
      {
        id: "u-1",
        name: "Test",
        email: "test@example.com",
        role: "USER",
      },
      "session-1",
    );
    const verified = await jwtVerify(
      token,
      new TextEncoder().encode(configured),
      { algorithms: ["HS256"] },
    );
    assert.equal(verified.payload.id, "u-1");
    assert.equal(verified.payload.sessionToken, "session-1");
    assert.equal(verified.payload.sub, "u-1");

    // Confirm the removed fallback secret cannot verify tokens signed with real config.
    await assert.rejects(() =>
      jwtVerify(
        token,
        new TextEncoder().encode("production-secret-change-in-env"),
        { algorithms: ["HS256"] },
      ),
    );
  } finally {
    if (saved.BETTER_AUTH_SECRET === undefined) delete process.env.BETTER_AUTH_SECRET;
    else process.env.BETTER_AUTH_SECRET = saved.BETTER_AUTH_SECRET;
    if (saved.AUTH_SECRET === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = saved.AUTH_SECRET;
    if (saved.NEXTAUTH_SECRET === undefined) delete process.env.NEXTAUTH_SECRET;
    else process.env.NEXTAUTH_SECRET = saved.NEXTAUTH_SECRET;
  }
});

test("static regression check: no fallback secret or raw cookie/auth header logging in auth paths", () => {
  const filesToCheck = [
    "apps/web/src/lib/auth/session.ts",
    "apps/web/src/lib/auth/index.ts",
    "apps/web/server/routes/auth.ts",
    "apps/web/server/lib/session.ts",
    "apps/web/server/middleware/session.ts",
    "apps/web/server/middleware/logging.ts",
    "apps/api/src/modules/auth/auth.handler.ts",
    "apps/api/src/common/auth/session.guard.ts",
    "apps/api/src/common/auth/session.service.ts",
    "apps/api/src/common/interceptors/logging.interceptor.ts",
  ];

  for (const rel of filesToCheck) {
    const content = fs.readFileSync(path.join(repoRoot, rel), "utf8");
    assert.equal(
      content.includes("production-secret-change-in-env"),
      false,
      `Hardcoded fallback secret found in ${rel}`,
    );
    assert.equal(
      /console\.(log|warn|error|info|debug)\([^)]*(get\(['"]cookie['"]\)|get\(['"]authorization['"]\)|forwarding.*cookie)/i.test(
        content,
      ),
      false,
      `Raw cookie/auth header logging found in ${rel}`,
    );
  }
});
