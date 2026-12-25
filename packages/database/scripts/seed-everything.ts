/**
 * Master idempotent development/test seed script:
 * - Ensures an ADMIN user exists from ADMIN_EMAIL / ADMIN_PASSWORD / ADMIN_NAME (never overwrites existing users).
 * - Ensures 3 TESTER and 4 USER dev accounts exist using SEED_TEST_PASSWORD (never overwrites existing users).
 * - Idempotently seeds sample issues with attachments and screenshots via lookup-and-create.
 * - Upserts database-driven CASL permission rules via @@unique([role, action, subject]).
 *
 * Safety rules:
 * - Refuses to run when NODE_ENV=production.
 * - Zero deleteMany / delete / truncate calls.
 * - Never prints password values.
 */
import "dotenv/config";
import type { Role, IssueType, Priority, Severity, IssueStatus } from "@prisma/client";
import { applyDatabaseUrlNormalization } from "../database-url";
import {
  assertNotProduction,
  ensureSeedIssue,
  ensureSeedUser,
  requireEnv,
  seedPermissions,
  validatePasswordStrength,
  type SeedPrismaClient,
} from "./seed-lib";

export const DEV_TEST_USERS: Array<{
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
];

export interface MasterIssueSeed {
  title: string;
  description: string;
  creatorEmail: string;
  type: IssueType;
  priority: Priority;
  severity: Severity;
  status: IssueStatus;
  url: string;
  filename: string;
  attachmentUrl: string;
  screenshotUrl: string;
}

export function buildMasterIssues(adminEmail: string): MasterIssueSeed[] {
  return [
    {
      title: "CASL authorization bypass: closed-state issues remain editable via direct API PUT",
      description:
        "Steps to reproduce:\n1. Submit a defect report and advance its finite-state lifecycle to CLOSED.\n2. As a standard user (author), the UI correctly disables the edit button.\n3. Send a direct PATCH request to /api/issues/:id with an updated description payload.\n\nExpected behavior:\nThe NestJS PoliciesGuard / CASL ability factory should evaluate the status condition and reject the request with HTTP 403 Forbidden.\n\nActual behavior:\nThe handler accepts the payload and updates the database record, bypassing the closed-state immutability rule.",
      creatorEmail: adminEmail,
      type: "BUG",
      priority: "HIGH",
      severity: "CRITICAL",
      status: "OPEN",
      url: "https://www.authgear.com/post/http-403-forbidden",
      filename: "casl-bypass-repro.pdf",
      attachmentUrl: "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf",
      screenshotUrl: "https://picsum.photos/seed/casl-403/800/600",
    },
    {
      title: "Memory leak in screenshot blob preview during repeated file attach cycles",
      description:
        "When a user repeatedly attaches and removes screenshot files from the evidence uploader without submitting the form, object URLs created by URL.createObjectURL() are never revoked on unmount.",
      creatorEmail: "tester1@ethiotelecom.test",
      type: "BUG",
      priority: "MEDIUM",
      severity: "MAJOR",
      status: "IN_PROGRESS",
      url: "https://developer.mozilla.org/en-US/docs/Web/API/URL/revokeObjectURL_static",
      filename: "heap-snapshot-cycle-10.json",
      attachmentUrl: "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf",
      screenshotUrl: "https://picsum.photos/seed/memory-leak/800/600",
    },
    {
      title: "Add cursor-based pagination to mobile issue listing endpoint",
      description:
        "The current GET /api/issues-mobile endpoint returns all issues in a single payload, sorted by createdAt DESC.",
      creatorEmail: "user3@ethiotelecom.test",
      type: "IMPROVEMENT",
      priority: "HIGH",
      severity: "MAJOR",
      status: "RESOLVED",
      url: "https://www.prisma.io/docs/orm/prisma-client/queries/pagination",
      filename: "cursor-pagination-rfc.pdf",
      attachmentUrl: "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf",
      screenshotUrl: "https://picsum.photos/seed/pagination/800/600",
    },
    {
      title: "Database connection pool exhaustion under concurrent QA load testing",
      description:
        "During load testing, the Prisma connection pool can saturate when long transactions hold connections.",
      creatorEmail: adminEmail,
      type: "BUG",
      priority: "HIGH",
      severity: "CRITICAL",
      status: "IN_PROGRESS",
      url: "https://www.prisma.io/docs/orm/prisma-client/setup-and-configuration/databases-connections/connection-pool",
      filename: "k6-load-test-results.csv",
      attachmentUrl: "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf",
      screenshotUrl: "https://picsum.photos/seed/pgpool/800/600",
    },
    {
      title: "Update BetterAuth session cookie maxAge to 7 days",
      description:
        "Align session cookie expiration to 7 days with server-side session revocation on logout.",
      creatorEmail: "user1@ethiotelecom.test",
      type: "IMPROVEMENT",
      priority: "LOW",
      severity: "MINOR",
      status: "CLOSED",
      url: "https://www.better-auth.com/docs/concepts/session-management",
      filename: "auth-config-patch.diff",
      attachmentUrl: "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf",
      screenshotUrl: "https://picsum.photos/seed/betterauth/800/600",
    },
    {
      title: "Regional office intermittent disconnection from main routing table",
      description:
        "Regional office reporting intermittent disconnection from the main server routing table.",
      creatorEmail: "tester1@ethiotelecom.test",
      type: "BUG",
      priority: "HIGH",
      severity: "CRITICAL",
      status: "OPEN",
      url: "https://github.com/ethiotelecom/network-issues/1",
      filename: "network_log_diag.txt",
      attachmentUrl: "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf",
      screenshotUrl: "https://picsum.photos/seed/network/800/600",
    },
    {
      title: "Upgrade billing database indices for performance",
      description:
        "Billing monthly query timeouts. Require composite indices on user account active states.",
      creatorEmail: "user1@ethiotelecom.test",
      type: "IMPROVEMENT",
      priority: "MEDIUM",
      severity: "MAJOR",
      status: "IN_PROGRESS",
      url: "https://github.com/ethiotelecom/billing/pull/42",
      filename: "migration_indices_plan.pdf",
      attachmentUrl: "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf",
      screenshotUrl: "https://picsum.photos/seed/billing/800/600",
    },
    {
      title: "Mobile App crash on payment page load",
      description:
        "App crashes when payment method is clicked under weak 3G connection.",
      creatorEmail: "tester2@ethiotelecom.test",
      type: "BUG",
      priority: "HIGH",
      severity: "CRITICAL",
      status: "RESOLVED",
      url: "https://github.com/ethiotelecom/mobile-app/issues/99",
      filename: "crash_stacktrace.log",
      attachmentUrl: "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf",
      screenshotUrl: "https://picsum.photos/seed/crash/800/600",
    },
    {
      title: "Add dark mode to internal admin console",
      description:
        "Request from operations team to reduce eye strain during night shifts.",
      creatorEmail: "user2@ethiotelecom.test",
      type: "IMPROVEMENT",
      priority: "LOW",
      severity: "MINOR",
      status: "CLOSED",
      url: "https://figma.com/file/internal-console-designs",
      filename: "dark_mode_mockup.png",
      attachmentUrl: "https://picsum.photos/seed/mockup-design/800/600",
      screenshotUrl: "https://picsum.photos/seed/figma-view/800/600",
    },
    {
      title: "SMS gateway API returns 504 gateway timeout",
      description:
        "Intermittent timeouts during peak messaging slots on weekends.",
      creatorEmail: "tester3@ethiotelecom.test",
      type: "BUG",
      priority: "HIGH",
      severity: "MAJOR",
      status: "OPEN",
      url: "https://status.sms-gateway.test",
      filename: "gateway_report.csv",
      attachmentUrl: "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf",
      screenshotUrl: "https://picsum.photos/seed/sms/800/600",
    },
    {
      title: "Refactor user authentication session storage",
      description:
        "Standardize authentication session storage on Better Auth and NestJS.",
      creatorEmail: "user3@ethiotelecom.test",
      type: "IMPROVEMENT",
      priority: "HIGH",
      severity: "MAJOR",
      status: "RESOLVED",
      url: "https://github.com/ethiotelecom/migration-hono/12",
      filename: "session_diagram.png",
      attachmentUrl: "https://picsum.photos/seed/diagram/800/600",
      screenshotUrl: "https://picsum.photos/seed/hono-routes/800/600",
    },
    {
      title: "Broken profile picture crop aspect ratio",
      description:
        "Profile picture appears stretched on tablet devices.",
      creatorEmail: "user4@ethiotelecom.test",
      type: "BUG",
      priority: "LOW",
      severity: "MINOR",
      status: "IN_PROGRESS",
      url: "https://github.com/ethiotelecom/profile/issues/3",
      filename: "aspect_ratio_fix.diff",
      attachmentUrl: "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf",
      screenshotUrl: "https://picsum.photos/seed/avatar/800/600",
    },
  ];
}

function inferMimeType(filename: string): string {
  if (filename.endsWith(".pdf")) return "application/pdf";
  if (filename.endsWith(".png")) return "image/png";
  if (filename.endsWith(".json")) return "application/json";
  if (filename.endsWith(".csv")) return "text/csv";
  return "text/plain";
}

export async function runSeedEverything(
  prisma: SeedPrismaClient,
  env: Record<string, string | undefined> = process.env,
) {
  assertNotProduction(env);

  const adminEmail = requireEnv("ADMIN_EMAIL", env).toLowerCase();
  const adminPassword = requireEnv("ADMIN_PASSWORD", env);
  validatePasswordStrength(adminPassword, "ADMIN_PASSWORD");
  const adminName = env.ADMIN_NAME?.trim() || "Admin";

  const testPassword = requireEnv("SEED_TEST_PASSWORD", env);
  validatePasswordStrength(testPassword, "SEED_TEST_PASSWORD");

  console.log("=== SEEDING DATABASE (NON-DESTRUCTIVE, IDEMPOTENT) ===\n");

  const userIdsByEmail: Record<string, string> = {};

  const adminResult = await ensureSeedUser(prisma, {
    email: adminEmail,
    name: adminName,
    password: adminPassword,
    role: "ADMIN",
  });
  userIdsByEmail[adminEmail] = adminResult.id;
  console.log(
    adminResult.created
      ? `✓ Created ADMIN user: ${adminResult.email}`
      : `✓ Preserved existing user ${adminResult.email} (role=${adminResult.role})`,
  );

  for (const userData of DEV_TEST_USERS) {
    const res = await ensureSeedUser(prisma, {
      email: userData.email,
      name: userData.name,
      password: testPassword,
      role: userData.role,
    });
    userIdsByEmail[userData.email] = res.id;
    console.log(
      res.created
        ? `✓ Created ${res.email} (${res.role})`
        : `✓ Preserved existing ${res.email} (${res.role})`,
    );
  }

  let issuesCreated = 0;
  let issuesPreserved = 0;

  for (const issueData of buildMasterIssues(adminEmail)) {
    const creatorId = userIdsByEmail[issueData.creatorEmail];
    if (!creatorId) {
      throw new Error(
        `Cannot seed issue "${issueData.title}": creator "${issueData.creatorEmail}" was not resolved.`,
      );
    }

    const issueRes = await ensureSeedIssue(prisma, {
      title: issueData.title,
      description: issueData.description,
      type: issueData.type,
      priority: issueData.priority,
      severity: issueData.severity,
      status: issueData.status,
      url: issueData.url,
      createdBy: creatorId,
      attachment: {
        url: issueData.attachmentUrl,
        filename: issueData.filename,
        mimeType: inferMimeType(issueData.filename),
        sizeBytes: 20485,
      },
      screenshot: {
        url: issueData.screenshotUrl,
        filename: "screenshot_evidence.jpg",
        mimeType: "image/jpeg",
        sizeBytes: 1048576,
      },
    });

    if (issueRes.created) {
      issuesCreated += 1;
    } else {
      issuesPreserved += 1;
    }
  }

  const permissionsCount = await seedPermissions(prisma);
  console.log(
    `✓ Issues: ${issuesCreated} created, ${issuesPreserved} existing preserved.`,
  );
  console.log(`✓ Upserted ${permissionsCount} CASL permission rules.`);

  return {
    adminId: adminResult.id,
    usersCount: Object.keys(userIdsByEmail).length,
    issuesCreated,
    issuesPreserved,
    permissionsCount,
  };
}

async function main() {
  assertNotProduction(process.env);
  applyDatabaseUrlNormalization();
  const { default: prisma } = await import("../index");
  try {
    await runSeedEverything(prisma as unknown as SeedPrismaClient, process.env);
    console.log("\n=== DATABASE SEEDING COMPLETED ===");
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
