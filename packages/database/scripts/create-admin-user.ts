/**
 * Safely create an initial ADMIN user from environment variables.
 *
 * Usage:
 *   ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='your-secure-password' ADMIN_NAME="Your Name" npm run seed:admin --workspace=@workspace/database
 *
 * Safety rules:
 *   - Refuses to run when NODE_ENV=production.
 *   - Never overwrites an existing user's password or role.
 *   - Never prints password values.
 */
import "dotenv/config";
import { applyDatabaseUrlNormalization } from "../database-url";
import {
  assertNotProduction,
  ensureSeedUser,
  requireEnv,
  validatePasswordStrength,
  type SeedPrismaClient,
} from "./seed-lib";

export async function runCreateAdminUser(
  prisma: SeedPrismaClient,
  env: Record<string, string | undefined> = process.env,
) {
  assertNotProduction(env);

  const email = requireEnv("ADMIN_EMAIL", env).toLowerCase();
  const password = requireEnv("ADMIN_PASSWORD", env);
  validatePasswordStrength(password, "ADMIN_PASSWORD");
  const displayName = env.ADMIN_NAME?.trim() || "Admin";

  const result = await ensureSeedUser(prisma, {
    email,
    name: displayName,
    password,
    role: "ADMIN",
  });

  if (!result.created) {
    console.log(
      `User already exists (${result.email}, role=${result.role}). Existing password and role were preserved unchanged.`,
    );
    return result;
  }

  console.log(`Admin user created successfully (${result.email}, role=${result.role}).`);
  return result;
}

async function main() {
  assertNotProduction(process.env);
  applyDatabaseUrlNormalization();
  const { default: prisma } = await import("../index");
  try {
    await runCreateAdminUser(prisma as unknown as SeedPrismaClient, process.env);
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
