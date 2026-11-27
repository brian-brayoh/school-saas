import { prisma } from "@/lib/db";

/**
 * Brute-force protection backed by Postgres, so it holds across every
 * serverless instance. A key collects failures in a rolling window; when it
 * reaches the limit it is locked for a while and the count starts again.
 */

export type Rule = { limit: number; windowMin: number; lockMin: number };

export const RULES = {
  account: { limit: 5, windowMin: 15, lockMin: 15 } satisfies Rule, // one email/phone on one host
  ip: { limit: 30, windowMin: 15, lockMin: 15 } satisfies Rule, // one address, any accounts
  setup: { limit: 5, windowMin: 60, lockMin: 60 } satisfies Rule, // platform setup code guesses
};

/** The caller's IP. On Vercel, x-real-ip / x-forwarded-for are set by the edge, not the client. */
export function clientIp(headers: Headers): string {
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real;
  const fwd = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || "unknown";
}

/** Minutes until the first of these keys unlocks, or 0 if none is locked. */
export async function lockedFor(keys: string[]): Promise<number> {
  const rows = await prisma.loginThrottle.findMany({ where: { key: { in: keys }, lockedUntil: { gt: new Date() } }, select: { lockedUntil: true } });
  if (rows.length === 0) return 0;
  const until = Math.max(...rows.map((r) => r.lockedUntil!.getTime()));
  return Math.max(1, Math.ceil((until - Date.now()) / 60_000));
}

export async function recordFailure(key: string, rule: Rule): Promise<void> {
  const [row] = await prisma.$queryRaw<{ failures: number }[]>`
    INSERT INTO "LoginThrottle" (key, failures, "windowStart", "updatedAt")
    VALUES (${key}, 1, now(), now())
    ON CONFLICT (key) DO UPDATE SET
      failures = CASE WHEN "LoginThrottle"."windowStart" < now() - make_interval(mins => ${rule.windowMin}::int)
                      THEN 1 ELSE "LoginThrottle".failures + 1 END,
      "windowStart" = CASE WHEN "LoginThrottle"."windowStart" < now() - make_interval(mins => ${rule.windowMin}::int)
                      THEN now() ELSE "LoginThrottle"."windowStart" END,
      "updatedAt" = now()
    RETURNING failures`;
  if (row && row.failures >= rule.limit) {
    await prisma.$executeRaw`
      UPDATE "LoginThrottle" SET "lockedUntil" = now() + make_interval(mins => ${rule.lockMin}::int), failures = 0, "windowStart" = now(), "updatedAt" = now()
      WHERE key = ${key}`;
  }
  // Light housekeeping: forget keys idle for a day (cheap, indexed).
  if (Math.random() < 0.02) await prisma.loginThrottle.deleteMany({ where: { updatedAt: { lt: new Date(Date.now() - 86_400_000) } } });
}

export async function clearKey(key: string): Promise<void> {
  await prisma.loginThrottle.deleteMany({ where: { key } });
}
