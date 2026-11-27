"use server";

import { revalidatePath } from "next/cache";
import { withTenant } from "@/lib/db";
import { requireSchool, FINANCE_ROLES, MANAGE_ROLES } from "@/lib/school";
import { audit } from "@/lib/audit";
import { parseKes } from "@/lib/money";
import { creditBalance, dispatchQueued, inQuietHours, queueMessages, type OutgoingSms } from "@/lib/sms";
import { NotEnoughCredit } from "@/lib/sms/credits";
import { paybillNumber, reminderRecipients, type Audience } from "@/lib/sms/recipients";
import { scheduleSmsDispatch } from "@/lib/sms/schedule";
import { fill, firstName, shillings, smsInfo, unknownPlaceholders } from "@/lib/sms/text";
import type { FormState } from "@/components/ActionForm";

export type ComposeState = {
  error?: string;
  ok?: string;
  preview?: {
    count: number;
    students: number;
    credits: number;
    balance: number;
    skippedNoPhone: number;
    samples: { to: string; body: string; segments: number }[];
  };
} | null;

const MAX_SEGMENTS = 3;

function parseAudience(fd: FormData): { audience: Audience; date: string; body: string } | { error: string } {
  const termId = String(fd.get("termId") ?? "");
  if (!termId) return { error: "Pick a term." };
  const scope = String(fd.get("scope") ?? "");
  const [kind, id] = scope.split(":");
  const minRaw = String(fd.get("min") ?? "").trim();
  const onlyOwing = fd.get("onlyOwing") === "on";
  const min = minRaw ? parseKes(minRaw) : null;
  if (minRaw && min === null) return { error: "Enter the minimum balance as a number, e.g. 1000." };
  const body = String(fd.get("body") ?? "").trim();
  if (!body) return { error: "Type the message." };
  const unknown = unknownPlaceholders(body);
  if (unknown.length) return { error: `Unknown field${unknown.length > 1 ? "s" : ""}: ${unknown.map((u) => `{${u}}`).join(", ")}. Use only the fields listed under the message box.` };
  return {
    audience: {
      termId,
      classId: kind === "class" ? id : null,
      streamId: kind === "stream" ? id : null,
      minBalanceCents: onlyOwing ? (min && min > 0n ? min : 1n) : 0n,
      allGuardians: fd.get("allGuardians") === "on",
    },
    date: String(fd.get("date") ?? "").trim().slice(0, 40),
    body,
  };
}

/** Preview (count, cost, sample texts) or send a fees reminder. Send requires a preview of the same count first. */
export async function composeReminder(_p: ComposeState, fd: FormData): Promise<ComposeState> {
  const { tenant, user } = await requireSchool(FINANCE_ROLES);
  if (!tenant.smsEnabled) return { error: "SMS is not switched on for your institution." };
  const parsed = parseAudience(fd);
  if ("error" in parsed) return { error: parsed.error };
  const { audience, date, body } = parsed;
  if (body.includes("{date}") && !date) return { error: "Your message uses {date}. Fill in the date box, e.g. Friday 5th December." };
  const intent = String(fd.get("intent") ?? "preview");

  try {
    return await withTenant(tenant.id, async (tx) => {
      const { recipients, skippedNoPhone } = await reminderRecipients(tx, audience);
      const paybill = await paybillNumber(tx);
      if (body.includes("{paybill}") && !paybill) return { error: "Your message uses {paybill}, but no M-Pesa paybill is set up. Add it under M-Pesa, or remove {paybill}." };

      const messages: OutgoingSms[] = recipients.map((r) => ({
        to: r.phone,
        studentId: r.studentId,
        kind: "reminder",
        body: fill(body, {
          school: tenant.name,
          parent: firstName(r.parentName),
          student: r.studentName,
          first: r.firstName,
          adm: r.admissionNo,
          class: r.className,
          balance: shillings(r.balanceCents > 0n ? r.balanceCents : 0n),
          paybill,
          date,
        }),
      }));
      const segs = messages.map((m) => smsInfo(m.body).segments);
      const longest = Math.max(0, ...segs);
      if (longest > MAX_SEGMENTS) return { error: `Some messages would be ${longest} SMS long. Shorten the text to keep each under ${MAX_SEGMENTS}.` };
      const credits = segs.reduce((a, b) => a + b, 0);
      const balance = await creditBalance(tx, tenant.id);
      const preview = {
        count: messages.length,
        students: new Set(recipients.map((r) => r.studentId)).size,
        credits,
        balance,
        skippedNoPhone,
        samples: messages.slice(0, 3).map((m, i) => ({ to: m.to, body: m.body, segments: segs[i] })),
      };

      if (intent !== "send") return { preview };
      if (messages.length === 0) return { error: "Nobody matches these filters.", preview };
      if (String(fd.get("confirmCount") ?? "") !== String(messages.length)) return { error: "The list changed since your preview. Check the new numbers and press Send again.", preview };
      if (inQuietHours()) return { error: "Bulk SMS is paused between 9 pm and 7 am so parents aren't woken. Send it in the morning.", preview };
      if (credits > balance) return { error: `You need ${credits.toLocaleString()} SMS credits but have ${balance.toLocaleString()}. Top up first.`, preview };

      const campaign = await tx.smsCampaign.create({
        data: {
          tenantId: tenant.id,
          title: `Fees reminder${date ? ` (${date})` : ""}`,
          body,
          audience: { ...audience, minBalanceCents: audience.minBalanceCents.toString(), date },
          recipients: messages.length,
          credits,
          createdById: user.id,
        },
      });
      await queueMessages(tx, tenant.id, messages.map((m) => ({ ...m, campaignId: campaign.id })), `Fees reminder to ${messages.length} parents`);
      await tx.smsTemplate.upsert({
        where: { tenantId_key: { tenantId: tenant.id, key: "balance_reminder" } },
        create: { tenantId: tenant.id, key: "balance_reminder", body },
        update: { body },
      });
      await audit(tx, { tenantId: tenant.id, actorUserId: user.id, action: "sms.reminder.send", entity: "SmsCampaign", entityId: campaign.id, after: { recipients: messages.length, credits } });
      scheduleSmsDispatch();
      revalidatePath("/sms");
      return { ok: `Queued ${messages.length.toLocaleString()} message${messages.length === 1 ? "" : "s"} (${credits.toLocaleString()} credits). They go out over the next few minutes; delivery shows below.` };
    }, { timeout: 60_000 });
  } catch (e) {
    if (e instanceof NotEnoughCredit) return { error: `You need ${e.needed} SMS credits but have ${e.available}. Top up first.` };
    throw e;
  }
}

export async function saveSmsSettings(_p: FormState, fd: FormData): Promise<FormState> {
  const { tenant, user } = await requireSchool(MANAGE_ROLES);
  const confirmations = fd.get("confirmations") === "on";
  const body = String(fd.get("paymentTemplate") ?? "").trim();
  if (!body) return { error: "The payment confirmation message can't be empty." };
  const unknown = unknownPlaceholders(body);
  if (unknown.length) return { error: `Unknown field${unknown.length > 1 ? "s" : ""}: ${unknown.map((u) => `{${u}}`).join(", ")}.` };
  if (body.length > 300) return { error: "Keep the confirmation under 300 characters (2 SMS)." };

  await withTenant(tenant.id, async (tx) => {
    await tx.tenant.update({ where: { id: tenant.id }, data: { smsPaymentConfirmations: confirmations } });
    await tx.smsTemplate.upsert({
      where: { tenantId_key: { tenantId: tenant.id, key: "payment_received" } },
      create: { tenantId: tenant.id, key: "payment_received", body },
      update: { body },
    });
    await audit(tx, { tenantId: tenant.id, actorUserId: user.id, action: "sms.settings", entity: "Tenant", entityId: tenant.id, after: { confirmations } });
  });
  revalidatePath("/sms");
  return { ok: confirmations ? "Saved. Parents get a text when a payment is receipted." : "Saved. Payment confirmations are off." };
}

/** Push anything still waiting (e.g. after a network hiccup). */
export async function sendQueuedNow() {
  const { tenant } = await requireSchool(FINANCE_ROLES);
  await dispatchQueued({ tenantId: tenant.id, limit: 500 });
  revalidatePath("/sms");
}
