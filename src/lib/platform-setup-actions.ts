"use server";

import bcrypt from "bcryptjs";
import { withSystem } from "@/lib/db";
import { currentHost } from "@/lib/school";
import { passwordProblem } from "@/lib/passwords";
import { codeMatches, setupCode } from "@/lib/platform-setup";
import { headers } from "next/headers";
import { clientIp, lockedFor, recordFailure, RULES } from "@/lib/throttle";
import type { FormState } from "@/components/ActionForm";

export async function createPlatformOwner(_p: FormState, fd: FormData): Promise<FormState> {
  if ((await currentHost()).area !== "admin") return { error: "Not available here." };
  if (!setupCode()) return { error: "Setup is closed." };

  const name = String(fd.get("name") ?? "").trim();
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const password = String(fd.get("password") ?? "");
  const confirm = String(fd.get("confirm") ?? "");
  const code = String(fd.get("code") ?? "");

  const ipKey = `setup:${clientIp(await headers())}`;
  if ((await lockedFor([ipKey])) > 0) return { error: "Too many wrong codes. Try again in an hour." };
  if (!codeMatches(code)) {
    await recordFailure(ipKey, RULES.setup);
    return { error: "That setup code is wrong." };
  }
  if (name.length < 2) return { error: "Enter your name." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Enter a valid email address." };
  if (password !== confirm) return { error: "The passwords don't match." };
  const problem = passwordProblem(password, { name, email });
  if (problem) return { error: problem };

  const passwordHash = await bcrypt.hash(password, 10);
  const result = await withSystem(async (tx) => {
    // Re-check inside the transaction so two people can't both claim it.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(424242)`;
    if ((await tx.user.count({ where: { isPlatformAdmin: true } })) > 0) return "closed" as const;
    await tx.user.upsert({
      where: { email },
      update: { name, passwordHash, isPlatformAdmin: true, mustChangePassword: false, sessionVersion: { increment: 1 } },
      create: { name, email, passwordHash, isPlatformAdmin: true },
    });
    return "ok" as const;
  });

  if (result === "closed") return { error: "Setup is closed: a platform admin already exists." };
  return { ok: "Your platform owner account is ready. Setup is now closed.", link: { href: "/login", label: "Sign in", sameTab: true } };
}
