import { timingSafeEqual, createHash } from "node:crypto";
import { prisma } from "@/lib/db";

/**
 * One-time sign-up for the platform owner at admin.<domain>/setup.
 * Open only while (a) PLATFORM_SETUP_CODE is set on the server and
 * (b) no platform admin exists. Once an admin is created it closes for good.
 */
export function setupCode(): string | null {
  const code = (process.env.PLATFORM_SETUP_CODE ?? "").trim();
  return code.length >= 16 ? code : null;
}

export async function setupIsOpen(): Promise<boolean> {
  if (!setupCode()) return false;
  return (await prisma.user.count({ where: { isPlatformAdmin: true } })) === 0;
}

/** Constant-time compare (hashing first makes the lengths equal). */
export function codeMatches(input: string): boolean {
  const code = setupCode();
  if (!code) return false;
  const a = createHash("sha256").update(input.trim()).digest();
  const b = createHash("sha256").update(code).digest();
  return timingSafeEqual(a, b);
}
