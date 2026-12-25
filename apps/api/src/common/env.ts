import { z } from 'zod';

const optionalNonEmptyString = z
  .string()
  .trim()
  .transform((v) => (v === '' ? undefined : v))
  .optional();

const optionalUrl = z
  .string()
  .trim()
  .transform((v) => (v === '' ? undefined : v))
  .refine(
    (v) => {
      if (v === undefined) return true;
      try {
        const parsed = new URL(v);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    },
    { message: 'Must be a valid http(s) URL' },
  )
  .optional();

const optionalOriginList = z
  .string()
  .trim()
  .transform((v) => (v === '' ? undefined : v))
  .refine(
    (v) => {
      if (v === undefined) return true;
      return v
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean)
        .every((origin) => {
          try {
            const parsed = new URL(origin);
            return parsed.protocol === 'http:' || parsed.protocol === 'https:';
          } catch {
            return false;
          }
        });
    },
    { message: 'Must be a comma-separated list of valid http(s) URLs' },
  )
  .optional();

const postgresUrlSchema = z
  .string({ message: 'Required' })
  .trim()
  .min(1, 'Required')
  .refine(
    (v) => {
      try {
        const parsed = new URL(v);
        return (
          parsed.protocol === 'postgres:' || parsed.protocol === 'postgresql:'
        );
      } catch {
        return false;
      }
    },
    { message: 'Must be a valid postgres:// or postgresql:// URL' },
  );

export const apiEnvSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    PORT: z.coerce
      .number()
      .int('Must be an integer')
      .min(1, 'Must be between 1 and 65535')
      .max(65535, 'Must be between 1 and 65535')
      .default(4000),
    HOST: z.string().trim().min(1, 'Must not be empty').default('0.0.0.0'),
    DATABASE_URL: postgresUrlSchema,
    BETTER_AUTH_SECRET: optionalNonEmptyString,
    AUTH_SECRET: optionalNonEmptyString,
    NEXTAUTH_SECRET: optionalNonEmptyString,
    BETTER_AUTH_URL: optionalUrl,
    NEXTAUTH_URL: optionalUrl,
    BETTER_AUTH_TRUSTED_ORIGINS: optionalOriginList,
    BETTER_AUTH_API_URL: optionalUrl,
    BETTER_AUTH_KV_URL: optionalUrl,
    BETTER_AUTH_API_KEY: optionalNonEmptyString,
    ALLOWED_ORIGINS: optionalOriginList,
    NEXT_PUBLIC_APP_URL: optionalUrl,
    BLOB_READ_WRITE_TOKEN: optionalNonEmptyString,
    VERCEL: optionalNonEmptyString,
  })
  .superRefine((data, ctx) => {
    const authSecret =
      data.BETTER_AUTH_SECRET ?? data.AUTH_SECRET ?? data.NEXTAUTH_SECRET;

    if (!authSecret) {
      ctx.addIssue({
        code: 'custom',
        path: ['BETTER_AUTH_SECRET'],
        message:
          'Required (set BETTER_AUTH_SECRET, or legacy AUTH_SECRET / NEXTAUTH_SECRET)',
      });
    } else if (data.NODE_ENV === 'production' && authSecret.length < 32) {
      ctx.addIssue({
        code: 'custom',
        path: ['BETTER_AUTH_SECRET'],
        message: 'Must be at least 32 characters in production',
      });
    }

    if (
      data.NODE_ENV === 'production' &&
      !data.BETTER_AUTH_URL &&
      !data.NEXTAUTH_URL
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['BETTER_AUTH_URL'],
        message: 'Required in production (valid http(s) URL)',
      });
    }
  });

export type ApiEnv = z.infer<typeof apiEnvSchema>;

/**
 * Validates NestJS API environment variables without ever printing secret values.
 */
export function validateApiEnv(
  rawEnv: Record<string, string | undefined> = process.env,
): ApiEnv {
  const result = apiEnvSchema.safeParse(rawEnv);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => {
        const key = issue.path.length > 0 ? issue.path.join('.') : 'ENV';
        return `  - ${key}: ${issue.message}`;
      })
      .join('\n');
    throw new Error(`[env] Invalid API environment configuration:\n${details}`);
  }
  return result.data;
}
