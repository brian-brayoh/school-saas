import type { Tx } from "@/lib/db";
import { invoiceBalance } from "@/lib/fees";
import { normalizeKePhone } from "@/lib/phone";

/**
 * What each student owes right now: every open or part-paid invoice (any term,
 * so arrears count) minus unused credit carried from overpayments.
 */
export async function studentBalances(tx: Tx, studentIds?: string[]): Promise<Map<string, bigint>> {
  const where = studentIds ? { studentId: { in: studentIds } } : {};
  const [invoices, credits] = await Promise.all([
    tx.invoice.findMany({ where: { ...where, status: { in: ["OPEN", "PARTIAL"] } }, select: { studentId: true, totalCents: true, paidCents: true, adjustments: true } }),
    tx.studentCredit.findMany({ where: { ...where, appliedAt: null }, select: { studentId: true, amountCents: true } }),
  ]);
  const out = new Map<string, bigint>();
  for (const inv of invoices) out.set(inv.studentId, (out.get(inv.studentId) ?? 0n) + invoiceBalance(inv));
  for (const c of credits) out.set(c.studentId, (out.get(c.studentId) ?? 0n) - c.amountCents);
  return out;
}

export async function paybillNumber(tx: Tx): Promise<string> {
  const chans = await tx.paymentChannel.findMany({ where: { type: "PAYBILL", isActive: true }, orderBy: { createdAt: "asc" } });
  return chans.find((c) => /^\d{5,7}$/.test(c.shortcode ?? ""))?.shortcode ?? ""; // skips "simulator"
}

export type Audience = {
  termId: string;
  classId?: string | null;
  streamId?: string | null;
  minBalanceCents: bigint; // 0 = everyone; >0 = only those owing at least this
  allGuardians: boolean; // false = primary guardian only (one SMS per student)
};

export type Recipient = {
  studentId: string;
  phone: string;
  parentName: string;
  studentName: string;
  firstName: string;
  admissionNo: string;
  className: string;
  balanceCents: bigint;
};

/** Students enrolled in the term (filtered) and the guardians who should get the SMS. */
export async function reminderRecipients(tx: Tx, a: Audience): Promise<{ recipients: Recipient[]; skippedNoPhone: number }> {
  const enrollments = await tx.enrollment.findMany({
    where: {
      termId: a.termId,
      student: { status: "ACTIVE" },
      ...(a.streamId ? { streamId: a.streamId } : a.classId ? { stream: { classId: a.classId } } : {}),
    },
    include: {
      stream: { include: { class: true } },
      student: { include: { guardians: { include: { guardian: true }, orderBy: { isPrimary: "desc" } } } },
    },
  });
  const balances = await studentBalances(tx, enrollments.map((e) => e.studentId));

  const recipients: Recipient[] = [];
  let skippedNoPhone = 0;
  for (const e of enrollments) {
    const s = e.student;
    const balance = balances.get(s.id) ?? 0n;
    if (a.minBalanceCents > 0n && balance < a.minBalanceCents) continue;

    const links = s.guardians.filter((g) => g.receivesSms);
    const chosen = a.allGuardians ? links : links.slice(0, 1); // primary first (ordered above)
    const seen = new Set<string>();
    let any = false;
    for (const link of chosen) {
      for (const raw of [link.guardian.phone]) {
        const phone = normalizeKePhone(raw);
        if (!phone || seen.has(phone)) continue;
        seen.add(phone);
        any = true;
        recipients.push({
          studentId: s.id,
          phone,
          parentName: link.guardian.name,
          studentName: `${s.firstName} ${s.lastName}`,
          firstName: s.firstName,
          admissionNo: s.admissionNo,
          className: e.stream.name === "Main" ? e.stream.class.name : `${e.stream.class.name} ${e.stream.name}`,
          balanceCents: balance,
        });
      }
    }
    if (!any) skippedNoPhone += 1;
  }
  recipients.sort((x, y) => x.className.localeCompare(y.className) || x.admissionNo.localeCompare(y.admissionNo));
  return { recipients, skippedNoPhone };
}
