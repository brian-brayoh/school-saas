import { prisma, withSystem, type Tx } from "@/lib/db";
import { normalizeKePhone } from "@/lib/phone";
import { changeCredits, creditBalance } from "./credits";
import { providerFor } from "./provider";
import { paybillNumber, studentBalances } from "./recipients";
import { DEFAULT_TEMPLATES, fill, firstName, shillings, smsInfo, type TemplateKey } from "./text";

export { creditBalance } from "./credits";

export async function getTemplate(tx: Tx, key: TemplateKey): Promise<string> {
  const t = await tx.smsTemplate.findFirst({ where: { key, isActive: true } });
  return t?.body ?? DEFAULT_TEMPLATES[key];
}

/** Bulk sends are held back at night (Nairobi time). Payment confirmations are not. */
export function inQuietHours(now = new Date()): boolean {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: "Africa/Nairobi" }).format(now));
  return hour >= 21 || hour < 7;
}

export type OutgoingSms = {
  to: string;
  body: string;
  kind: "payment" | "reminder" | "other";
  studentId?: string;
  campaignId?: string;
  relatedType?: string;
  relatedId?: string;
};

/**
 * Charge credits for, and queue, a set of messages in the caller's transaction.
 * Throws NotEnoughCredit (before writing anything) if the school can't afford them.
 */
export async function queueMessages(tx: Tx, tenantId: string, items: OutgoingSms[], reason: string) {
  if (items.length === 0) return { count: 0, credits: 0 };
  const rows = items.map((m) => ({ ...m, segments: smsInfo(m.body).segments }));
  const credits = rows.reduce((n, r) => n + r.segments, 0);
  await changeCredits(tx, tenantId, -credits, reason);
  await tx.smsMessage.createMany({
    data: rows.map((r) => ({
      tenantId,
      toPhone: r.to,
      body: r.body,
      segments: r.segments,
      kind: r.kind,
      studentId: r.studentId ?? null,
      campaignId: r.campaignId ?? null,
      relatedType: r.relatedType ?? null,
      relatedId: r.relatedId ?? null,
    })),
  });
  return { count: rows.length, credits };
}

/**
 * Text the parent(s) when a payment is receipted. Runs inside the payment's
 * transaction, so it never fails the payment: if SMS is off, there's no phone,
 * or credit has run out, it quietly does nothing.
 */
export async function queuePaymentConfirmation(tx: Tx, tenantId: string, paymentId: string, receiptNumber: string) {
  const tenant = await tx.tenant.findUnique({ where: { id: tenantId } });
  if (!tenant?.smsEnabled || !tenant.smsPaymentConfirmations) return;

  const payment = await tx.payment.findUnique({
    where: { id: paymentId },
    include: { student: { include: { guardians: { include: { guardian: true }, orderBy: { isPrimary: "desc" } } } } },
  });
  if (!payment?.student || payment.amountCents <= 0n) return;
  const s = payment.student;

  const link = s.guardians.find((g) => g.receivesSms && normalizeKePhone(g.guardian.phone));
  const phone = normalizeKePhone(link?.guardian.phone) ?? normalizeKePhone(payment.payerPhone); // payer's number only if Daraja didn't mask it
  if (!phone) return;

  const balance = (await studentBalances(tx, [s.id])).get(s.id) ?? 0n;
  const body = fill(await getTemplate(tx, "payment_received"), {
    school: tenant.name,
    parent: firstName(link?.guardian.name ?? payment.payerName),
    student: `${s.firstName} ${s.lastName}`,
    first: s.firstName,
    adm: s.admissionNo,
    amount: shillings(payment.amountCents),
    receipt: receiptNumber,
    balance: shillings(balance > 0n ? balance : 0n),
    paybill: await paybillNumber(tx),
  });

  const needed = smsInfo(body).segments;
  if ((await creditBalance(tx, tenantId)) < needed) return; // out of credit: skip, never block the payment
  await queueMessages(tx, tenantId, [{ to: phone, body, kind: "payment", studentId: s.id, relatedType: "Payment", relatedId: payment.id }], `Payment confirmation ${receiptNumber}`);
}

type Claimed = { id: string; tenantId: string; toPhone: string; body: string; segments: number; error: string | null };

/**
 * Send up to `limit` queued messages. Each one is claimed (QUEUED → SENDING) with
 * SKIP LOCKED, so two dispatchers running at once never send the same SMS twice.
 */
export async function dispatchQueued(opts: { tenantId?: string; limit?: number } = {}) {
  const limit = Math.min(Math.max(opts.limit ?? 200, 1), 1000);

  // Messages stuck in SENDING (the server stopped mid-send) are marked failed, not resent,
  // because they may already have reached the phone.
  await withSystem((tx) => tx.smsMessage.updateMany({
    where: { status: "SENDING", updatedAt: { lt: new Date(Date.now() - 15 * 60_000) } },
    data: { status: "FAILED", error: "Sending was interrupted. It may or may not have been delivered." },
  }));

  const claimed = await withSystem((tx) =>
    opts.tenantId
      ? tx.$queryRaw<Claimed[]>`
          UPDATE "SmsMessage" SET status = 'SENDING', "updatedAt" = now()
          WHERE id IN (SELECT id FROM "SmsMessage" WHERE status = 'QUEUED' AND "tenantId" = ${opts.tenantId}
                       ORDER BY "createdAt" LIMIT ${limit} FOR UPDATE SKIP LOCKED)
          RETURNING id, "tenantId", "toPhone", body, segments, error`
      : tx.$queryRaw<Claimed[]>`
          UPDATE "SmsMessage" SET status = 'SENDING', "updatedAt" = now()
          WHERE id IN (SELECT id FROM "SmsMessage" WHERE status = 'QUEUED'
                       ORDER BY "createdAt" LIMIT ${limit} FOR UPDATE SKIP LOCKED)
          RETURNING id, "tenantId", "toPhone", body, segments, error`,
  );
  if (claimed.length === 0) return { sent: 0, failed: 0 };

  const tenants = new Map((await prisma.tenant.findMany({ where: { id: { in: [...new Set(claimed.map((c) => c.tenantId))] } }, select: { id: true, slug: true, smsSenderId: true } })).map((t) => [t.id, t]));
  const defaultSender = (process.env.SMS_DEFAULT_SENDER ?? "").trim() || null;

  let sent = 0;
  let failed = 0;
  const CONCURRENCY = 6;
  for (let i = 0; i < claimed.length; i += CONCURRENCY) {
    const chunk = claimed.slice(i, i + CONCURRENCY);
    const results = await Promise.all(chunk.map(async (m) => {
      const t = tenants.get(m.tenantId);
      return { m, r: await providerFor(t?.slug ?? "").send(m.toPhone, m.body, t?.smsSenderId || defaultSender) };
    }));
    await withSystem(async (tx) => {
      for (const { m, r } of results) {
        if (r.ok) {
          sent += 1;
          await tx.smsMessage.update({ where: { id: m.id }, data: { status: r.status, providerMessageId: r.providerMessageId, costCents: r.costCents, sentAt: new Date(), error: null } });
        } else if (r.retryable && !m.error) {
          await tx.smsMessage.update({ where: { id: m.id }, data: { status: "QUEUED", error: r.error } }); // one retry later
        } else {
          failed += 1;
          await tx.smsMessage.update({ where: { id: m.id }, data: { status: "FAILED", error: r.error } });
          await changeCredits(tx, m.tenantId, m.segments, "Refund: message not accepted by the network");
        }
      }
    });
  }
  return { sent, failed };
}

/** Delivery report from Africa's Talking. */
export async function recordDelivery(providerMessageId: string, status: string, failureReason?: string | null) {
  const map: Record<string, "DELIVERED" | "FAILED" | "SENT"> = { Success: "DELIVERED", Sent: "SENT", Buffered: "SENT", Submitted: "SENT", Failed: "FAILED", Rejected: "FAILED" };
  const next = map[status];
  if (!next) return 0;
  const r = await withSystem((tx) => tx.smsMessage.updateMany({
    where: { providerMessageId, status: { in: ["SENT", "SENDING"] } },
    data: { status: next, ...(next === "FAILED" && { error: failureReason || status }) },
  }));
  return r.count;
}
