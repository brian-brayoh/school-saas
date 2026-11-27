import type { Tx } from "@/lib/db";

/** Free credits a school gets once, the first time SMS is switched on. */
export function starterCredits(): number {
  const n = Number(process.env.SMS_STARTER_CREDITS ?? 500);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 500;
}

/** Serialise ledger writes per school so balanceAfter is always right. */
async function lock(tx: Tx, tenantId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"sms-credits:" + tenantId}))`;
}

export async function creditBalance(tx: Tx, tenantId: string): Promise<number> {
  const last = await tx.smsCreditLedger.findFirst({ where: { tenantId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { balanceAfter: true } });
  return last?.balanceAfter ?? 0;
}

export class NotEnoughCredit extends Error {
  constructor(public needed: number, public available: number) {
    super(`Not enough SMS credit: ${needed} needed, ${available} available`);
  }
}

/**
 * Add (+) or use (−) credits. Using more than the balance throws NotEnoughCredit
 * before anything is written, so the caller's transaction stays usable.
 */
export async function changeCredits(tx: Tx, tenantId: string, delta: number, reason: string): Promise<number> {
  if (!Number.isInteger(delta) || delta === 0) throw new Error("Credit change must be a whole, non-zero number");
  await lock(tx, tenantId);
  const balance = await creditBalance(tx, tenantId);
  if (delta < 0 && balance + delta < 0) throw new NotEnoughCredit(-delta, balance);
  const balanceAfter = balance + delta;
  await tx.smsCreditLedger.create({ data: { tenantId, delta, reason: reason.slice(0, 200), balanceAfter } });
  return balanceAfter;
}
