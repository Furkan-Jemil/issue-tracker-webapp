import { cookies, headers } from "next/headers";
import { cache } from "react";
import prisma from "@/lib/prisma";
import type { Role } from "@prisma/client";
import { SignJWT, jwtVerify } from "jose";
import { getWebAuthSecret } from "@/lib/env";

export type AppUser = {
  id: string;
  name: string;
  email: string;
  role: Role;
};

export type AppSession = {
  user: AppUser;
};

function getSecret(): Uint8Array {
  return new TextEncoder().encode(getWebAuthSecret());
}

export async function createSessionJWT(
  user: AppUser,
  sessionToken: string
): Promise<string> {
  return new SignJWT({ ...user, sessionToken })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setExpirationTime("7d")
    .setIssuedAt()
    .sign(getSecret());
}

/**
 * Reads the session token from cookies and verifies it.
 * Tries instant in-memory JWT verification first for 3-segment JWT tokens,
 * with a fallback to database lookup for raw session tokens.
 * Wrapped in `cache()` so layout + page in the same RSC request only call this once.
 */
export const getAppSession = cache(async (reqHeaders?: Headers): Promise<AppSession | null> => {
  let token: string | undefined;

  if (reqHeaders) {
    const authHeader = reqHeaders.get("authorization") || "";
    if (authHeader.startsWith("Bearer ")) token = authHeader.slice(7);
  }

  if (!token) {
    try {
      const cookieStore = await cookies();
      token = cookieStore.get("better-auth.session_token")?.value;
    } catch {}
  }

  if (!token) {
    try {
      const headerStore = await headers();
      const authHeader = headerStore.get("authorization") || "";
      if (authHeader.startsWith("Bearer ")) token = authHeader.slice(7);
    } catch {}
  }

  if (!token) return null;

  // 1. Fast path: verify signed HS256 JWT tokens.
  // Resolve the secret OUTSIDE the JOSE catch block so missing/empty secret
  // configuration fails closed loudly instead of silently falling back.
  if (token.split(".").length === 3) {
    const secret = getSecret();
    try {
      const { payload } = await jwtVerify(token, secret, {
        algorithms: ["HS256"],
      });
      if (payload && payload.id && payload.email) {
        return {
          user: {
            id: String(payload.id),
            name: String(payload.name || payload.email),
            email: String(payload.email),
            role: (payload.role as Role) || "USER",
          },
        };
      }
    } catch {
      // Invalid or expired JWT — fall through to DB lookup below.
    }
  }

  // 2. Fallback: query database directly for raw UUID tokens
  try {
    const session = await prisma.session.findUnique({
      where: { token },
      select: { userId: true, expiresAt: true },
    });
    if (!session || session.expiresAt.getTime() < Date.now()) {
      return null;
    }

    const user = await prisma.user.findUnique({
      where: { id: session.userId },
      select: { id: true, name: true, email: true, role: true },
    });
    if (!user) return null;

    return {
      user: {
        id: user.id,
        name: user.name || user.email,
        email: user.email,
        role: user.role,
      },
    };
  } catch (error) {
    const errorType = error instanceof Error ? error.name : "UnknownError";
    console.error("Error reading session from DB:", errorType);
    return null;
  }
});
