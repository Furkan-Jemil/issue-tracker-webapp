import bcrypt from "bcryptjs";
import type {
  IssueStatus,
  IssueType,
  Priority,
  Role,
  Severity,
} from "@prisma/client";

/**
 * Minimal Prisma-like interface used by seed helpers so unit tests can inject
 * an in-memory mock without connecting to any real database.
 */
export interface SeedPrismaClient {
  user: {
    findUnique(args: {
      where: { email: string };
      select?: Record<string, boolean>;
    }): Promise<{ id: string; email: string; role: Role; name?: string } | null>;
    create(args: {
      data: {
        name: string;
        email: string;
        password: string;
        role: Role;
      };
    }): Promise<{ id: string; email: string; role: Role; name: string }>;
  };
  account: {
    create(args: {
      data: {
        userId: string;
        accountId: string;
        providerId: string;
        password: string;
      };
    }): Promise<unknown>;
  };
  issue: {
    findFirst(args: {
      where: { title: string; createdBy: string };
      select?: Record<string, boolean>;
    }): Promise<{ id: string } | null>;
    create(args: {
      data: {
        title: string;
        description: string;
        type: IssueType;
        priority: Priority;
        severity: Severity;
        status: IssueStatus;
        url?: string | null;
        createdBy: string;
      };
    }): Promise<{ id: string; title: string; status: IssueStatus }>;
  };
  attachment: {
    findFirst(args: {
      where: { issueId: string; filename: string };
      select?: Record<string, boolean>;
    }): Promise<{ id: string } | null>;
    create(args: {
      data: {
        issueId: string;
        uploaderId: string;
        url: string;
        filename: string;
        mimeType: string;
        sizeBytes: number;
      };
    }): Promise<unknown>;
  };
  screenshot: {
    findFirst(args: {
      where: { issueId: string; filename: string };
      select?: Record<string, boolean>;
    }): Promise<{ id: string } | null>;
    create(args: {
      data: {
        issueId: string;
        url: string;
        filename: string;
        mimeType: string;
        sizeBytes: number;
      };
    }): Promise<unknown>;
  };
  permission: {
    upsert(args: {
      where: {
        role_action_subject: {
          role: Role;
          action: string;
          subject: string;
        };
      };
      update: { inverted: boolean };
      create: {
        role: Role;
        action: string;
        subject: string;
        inverted: boolean;
      };
    }): Promise<unknown>;
  };
  $transaction<T>(fn: (tx: SeedPrismaClient) => Promise<T>): Promise<T>;
}

/**
 * Refuses seed execution when NODE_ENV=production.
 * No bypass flag is supported by design.
 */
export function assertNotProduction(
  env: Record<string, string | undefined> = process.env,
): void {
  const nodeEnv = env.NODE_ENV?.trim().toLowerCase();
  if (nodeEnv === "production") {
    throw new Error(
      "Seed scripts are blocked when NODE_ENV=production to protect production data.",
    );
  }
}

/**
 * Reads a required environment variable without ever logging or returning its
 * value in error messages.
 */
export function requireEnv(
  name: string,
  env: Record<string, string | undefined> = process.env,
): string {
  const value = env[name]?.trim();
  if (!value) {
    throw new Error(
      `Missing required environment variable: ${name}. Set ${name} before running this seed script.`,
    );
  }
  return value;
}

export function validatePasswordStrength(password: string, envName: string): void {
  if (password.length < 8) {
    throw new Error(
      `${envName} must be at least 8 characters long.`,
    );
  }
}

export interface EnsureUserInput {
  email: string;
  name: string;
  password: string;
  role: Role;
}

export interface EnsureUserResult {
  id: string;
  email: string;
  role: Role;
  created: boolean;
}

/**
 * Idempotently ensures a user and its credential Account exist.
 * NEVER overwrites an existing user's password or role.
 */
export async function ensureSeedUser(
  prisma: SeedPrismaClient,
  input: EnsureUserInput,
): Promise<EnsureUserResult> {
  const normalizedEmail = input.email.trim().toLowerCase();
  if (!normalizedEmail || !normalizedEmail.includes("@")) {
    throw new Error("Invalid seed user email address.");
  }
  if (!input.name.trim()) {
    throw new Error("Seed user name must not be empty.");
  }
  if (!input.password) {
    throw new Error("Seed user password must not be empty.");
  }

  const existing = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true, email: true, role: true },
  });

  if (existing) {
    return {
      id: existing.id,
      email: existing.email,
      role: existing.role,
      created: false,
    };
  }

  const passwordHash = await bcrypt.hash(input.password, 10);

  return prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        name: input.name.trim(),
        email: normalizedEmail,
        password: passwordHash,
        role: input.role,
      },
    });

    await tx.account.create({
      data: {
        userId: user.id,
        accountId: user.id,
        providerId: "credential",
        password: passwordHash,
      },
    });

    return {
      id: user.id,
      email: user.email,
      role: user.role,
      created: true,
    };
  });
}

export interface SeedIssueInput {
  title: string;
  description: string;
  type: IssueType;
  priority: Priority;
  severity: Severity;
  status: IssueStatus;
  url?: string | null;
  createdBy: string;
  attachment?: {
    url: string;
    filename: string;
    mimeType: string;
    sizeBytes: number;
  };
  screenshot?: {
    url: string;
    filename: string;
    mimeType: string;
    sizeBytes: number;
  };
}

export interface EnsureIssueResult {
  id: string;
  title: string;
  created: boolean;
}

/**
 * Idempotently seeds an issue (and optional initial attachment/screenshot)
 * using lookup-and-create on (title, createdBy) inside a transaction.
 * Does not overwrite existing issues.
 */
export async function ensureSeedIssue(
  prisma: SeedPrismaClient,
  input: SeedIssueInput,
): Promise<EnsureIssueResult> {
  if (!input.title.trim()) {
    throw new Error("Seed issue title must not be empty.");
  }
  if (!input.description.trim()) {
    throw new Error(`Seed issue "${input.title}" description must not be empty.`);
  }
  if (!input.createdBy) {
    throw new Error(`Seed issue "${input.title}" is missing createdBy.`);
  }

  const existing = await prisma.issue.findFirst({
    where: { title: input.title, createdBy: input.createdBy },
    select: { id: true },
  });

  if (existing) {
    return {
      id: existing.id,
      title: input.title,
      created: false,
    };
  }

  return prisma.$transaction(async (tx) => {
    const issue = await tx.issue.create({
      data: {
        title: input.title,
        description: input.description,
        type: input.type,
        priority: input.priority,
        severity: input.severity,
        status: input.status,
        url: input.url ?? null,
        createdBy: input.createdBy,
      },
    });

    if (input.attachment) {
      await tx.attachment.create({
        data: {
          issueId: issue.id,
          uploaderId: input.createdBy,
          url: input.attachment.url,
          filename: input.attachment.filename,
          mimeType: input.attachment.mimeType,
          sizeBytes: input.attachment.sizeBytes,
        },
      });
    }

    if (input.screenshot) {
      await tx.screenshot.create({
        data: {
          issueId: issue.id,
          url: input.screenshot.url,
          filename: input.screenshot.filename,
          mimeType: input.screenshot.mimeType,
          sizeBytes: input.screenshot.sizeBytes,
        },
      });
    }

    return {
      id: issue.id,
      title: issue.title,
      created: true,
    };
  });
}

export interface CaslPermissionSeedRule {
  role: Role;
  action: string;
  subject: string;
  inverted: boolean;
}

export const DEFAULT_CASL_PERMISSION_RULES: CaslPermissionSeedRule[] = (() => {
  const rules: CaslPermissionSeedRule[] = [
    { role: "ADMIN", action: "manage", subject: "all", inverted: false },
  ];
  const nonAdminRoles: Role[] = ["USER", "TESTER"];
  for (const role of nonAdminRoles) {
    rules.push(
      { role, action: "create", subject: "Issue", inverted: false },
      { role, action: "read", subject: "Issue", inverted: false },
      { role, action: "update", subject: "Issue", inverted: false },
      { role, action: "delete", subject: "Issue", inverted: true },
      { role, action: "create", subject: "Comment", inverted: false },
      { role, action: "read", subject: "Comment", inverted: false },
      { role, action: "read", subject: "Notification", inverted: false },
      { role, action: "read", subject: "IssueHistory", inverted: false },
    );
  }
  return rules;
})();

/**
 * Idempotently upserts database-driven CASL permission rules using the
 * schema's @@unique([role, action, subject]) constraint.
 */
export async function seedPermissions(
  prisma: SeedPrismaClient,
  rules: CaslPermissionSeedRule[] = DEFAULT_CASL_PERMISSION_RULES,
): Promise<number> {
  for (const rule of rules) {
    await prisma.permission.upsert({
      where: {
        role_action_subject: {
          role: rule.role,
          action: rule.action,
          subject: rule.subject,
        },
      },
      update: { inverted: rule.inverted },
      create: rule,
    });
  }
  return rules.length;
}
