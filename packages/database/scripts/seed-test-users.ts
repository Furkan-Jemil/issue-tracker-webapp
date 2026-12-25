/**
 * Idempotently seed local development/test users (3 testers + 4 regular users + 1 admin).
 *
 * Required environment variables:
 *   - SEED_TEST_PASSWORD (min 8 chars; used only when creating missing test accounts)
 *
 * Safety rules:
 *   - Refuses to run when NODE_ENV=production.
 *   - Never prints password values to stdout.
 *   - Never overwrites existing users' passwords or roles.
 */
import "dotenv/config";
import type { Role } from "@prisma/client";
import { applyDatabaseUrlNormalization } from "../database-url";
import {
  assertNotProduction,
  ensureSeedUser,
  requireEnv,
  validatePasswordStrength,
  type SeedPrismaClient,
} from "./seed-lib";

export const TEST_USER_DEFINITIONS: Array<{
  email: string;
  name: string;
  role: Role;
}> = [
  { email: "tester1@ethiotelecom.test", name: "Tester One", role: "TESTER" },
  { email: "tester2@ethiotelecom.test", name: "Tester Two", role: "TESTER" },
  { email: "tester3@ethiotelecom.test", name: "Tester Three", role: "TESTER" },
  { email: "user1@ethiotelecom.test", name: "User One", role: "USER" },
  { email: "user2@ethiotelecom.test", name: "User Two", role: "USER" },
  { email: "user3@ethiotelecom.test", name: "User Three", role: "USER" },
  { email: "user4@ethiotelecom.test", name: "User Four", role: "USER" },
  { email: "admin@ethiotelecom.test", name: "Administrator", role: "ADMIN" },
];

export async function runSeedTestUsers(
  prisma: SeedPrismaClient,
  env: Record<string, string | undefined> = process.env,
) {
  assertNotProduction(env);

  const testPassword = requireEnv("SEED_TEST_PASSWORD", env);
  validatePasswordStrength(testPassword, "SEED_TEST_PASSWORD");

  console.log("Ensuring test users exist (non-destructive)...\n");

  const results = [];
  for (const userData of TEST_USER_DEFINITIONS) {
    const result = await ensureSeedUser(prisma, {
      email: userData.email,
      name: userData.name,
      password: testPassword,
      role: userData.role,
    });
    results.push(result);
    console.log(
      result.created
        ? `✓ Created ${result.email} (${result.role})`
        : `✓ Preserved existing ${result.email} (${result.role})`,
    );
  }

  return results;
}

async function main() {
  assertNotProduction(process.env);
  applyDatabaseUrlNormalization();
  const { default: prisma } = await import("../index");
  try {
    await runSeedTestUsers(prisma as unknown as SeedPrismaClient, process.env);
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
