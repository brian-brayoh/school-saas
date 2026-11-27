import type { Metadata } from "next";
import Link from "next/link";
import { withTenant } from "@/lib/db";
import { requireSchool, can, FINANCE_ROLES, MANAGE_ROLES } from "@/lib/school";
import { creditBalance, getTemplate } from "@/lib/sms";
import { formatKePhone } from "@/lib/phone";
import { ActionForm } from "@/components/ActionForm";
import { Card, Notice, PageHeader, btnSecondaryCls, inputCls } from "@/components/ui";
import { resolveTerm, termLabel } from "../fees/terms";
import { ReminderComposer } from "./ReminderComposer";
import { saveSmsSettings, sendQueuedNow } from "./actions";

export const metadata: Metadata = { title: "SMS to parents" };

const STATUS_STYLE: Record<string, string> = {
  QUEUED: "bg-stone-100 text-stone-700",
  SENDING: "bg-sky-50 text-sky-800",
  SENT: "bg-sky-50 text-sky-800",
  DELIVERED: "bg-emerald-50 text-emerald-800",
  FAILED: "bg-red-50 text-red-800",
};
const STATUS_LABEL: Record<string, string> = { QUEUED: "Waiting", SENDING: "Sending", SENT: "Sent", DELIVERED: "Delivered", FAILED: "Failed" };

export default async function SmsPage() {
  const { tenant, role, labels: L } = await requireSchool(FINANCE_ROLES);

  if (!tenant.smsEnabled) {
    return (
      <>
        <PageHeader title="SMS to parents" />
        <Card>
          <p className="text-sm text-stone-700">SMS isn&apos;t switched on for {tenant.name} yet. With it, parents get a text the moment a payment is receipted, and you can send fees reminders to a whole class in a minute.</p>
          <p className="mt-2 text-sm text-stone-700">To switch it on, contact the Ada team. You start with free credits.</p>
        </Card>
      </>
    );
  }

  const d = await withTenant(tenant.id, async (tx) => {
    const { term, terms } = await resolveTerm(tx);
    const [balance, classes, paymentTemplate, reminderTemplate, recent, campaigns, queued, ledger] = await Promise.all([
      creditBalance(tx, tenant.id),
      tx.class.findMany({ orderBy: { sortOrder: "asc" }, include: { streams: { orderBy: { name: "asc" } } } }),
      getTemplate(tx, "payment_received"),
      getTemplate(tx, "balance_reminder"),
      tx.smsMessage.findMany({ orderBy: { createdAt: "desc" }, take: 40 }),
      tx.smsCampaign.findMany({ orderBy: { createdAt: "desc" }, take: 8 }),
      tx.smsMessage.count({ where: { status: "QUEUED" } }),
      tx.smsCreditLedger.findMany({ where: { delta: { gt: 0 } }, orderBy: { createdAt: "desc" }, take: 5 }),
    ]);
    const campaignStats = campaigns.length
      ? await tx.smsMessage.groupBy({ by: ["campaignId", "status"], where: { campaignId: { in: campaigns.map((c) => c.id) } }, _count: { _all: true } })
      : [];
    return { term, terms, balance, classes, paymentTemplate, reminderTemplate, recent, campaigns, campaignStats, queued, ledger };
  });

  const scopes = d.classes.flatMap((c) => [
    { value: `class:${c.id}`, label: `${c.name} (all)` },
    ...(c.streams.length > 1 ? c.streams.map((s) => ({ value: `stream:${s.id}`, label: `${c.name} ${s.name}` })) : []),
  ]);
  const stat = (id: string, status: string) => d.campaignStats.find((s) => s.campaignId === id && s.status === status)?._count._all ?? 0;

  return (
    <>
      <PageHeader title="SMS to parents" description={tenant.smsSenderId ? `Messages show as ${tenant.smsSenderId}.` : "Messages show under the shared Ada sender until your own sender name is approved."} />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Card>
          <div className="text-sm text-stone-500">Credits left</div>
          <div className={`mt-1 text-3xl font-semibold tabular-nums ${d.balance < 100 ? "text-red-700" : ""}`}>{d.balance.toLocaleString()}</div>
          <div className="mt-1 text-xs text-stone-500">1 credit = 1 SMS of up to 160 characters.{d.balance < 100 && " Running low: ask Ada to top up."}</div>
        </Card>
        <Card className="sm:col-span-2">
          <div className="text-sm text-stone-500">Payment confirmations</div>
          <div className="mt-1 font-medium">{tenant.smsPaymentConfirmations ? "On: parents get a text for every receipted payment" : "Off"}</div>
          {d.queued > 0 && (
            <form action={sendQueuedNow} className="mt-3 flex items-center gap-3 text-sm">
              <span>{d.queued} message{d.queued === 1 ? " is" : "s are"} waiting to go out.</span>
              <button className={`${btnSecondaryCls} px-3 py-1 text-xs`}>Send now</button>
            </form>
          )}
        </Card>
      </div>

      <Card title="Send a fees reminder" className="mb-6">
        {!d.term ? (
          <Notice>Set a current term under <Link className="underline" href="/setup">{L.setup}</Link> first.</Notice>
        ) : (
          <ReminderComposer
            terms={d.terms.map((t) => ({ value: t.id, label: termLabel(t) }))}
            currentTermId={d.term.id}
            scopes={scopes}
            defaultBody={d.reminderTemplate}
            studentsWord={L.students.toLowerCase()}
          />
        )}
      </Card>

      {d.campaigns.length > 0 && (
        <Card title="Reminders sent" className="mb-6">
          <table className="w-full text-sm">
            <thead className="text-left text-stone-500"><tr><th className="pb-2">When</th><th>Reminder</th><th className="text-right">Sent to</th><th className="text-right">Delivered</th><th className="text-right">Failed</th><th className="text-right">Credits</th></tr></thead>
            <tbody className="divide-y divide-stone-100">
              {d.campaigns.map((c) => (
                <tr key={c.id}>
                  <td className="py-2 whitespace-nowrap">{c.createdAt.toLocaleString("en-KE", { timeZone: "Africa/Nairobi", dateStyle: "medium", timeStyle: "short" })}</td>
                  <td>{c.title}</td>
                  <td className="text-right tabular-nums">{c.recipients}</td>
                  <td className="text-right tabular-nums">{stat(c.id, "DELIVERED")}</td>
                  <td className="text-right tabular-nums">{stat(c.id, "FAILED")}</td>
                  <td className="text-right tabular-nums">{c.credits}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <Card title="Recent messages" className="mb-6">
        {d.recent.length === 0 ? (
          <p className="text-sm text-stone-500">Nothing sent yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-stone-500"><tr><th className="pb-2">When</th><th>To</th><th>Message</th><th>Status</th></tr></thead>
              <tbody className="divide-y divide-stone-100">
                {d.recent.map((m) => (
                  <tr key={m.id} className="align-top">
                    <td className="py-2 whitespace-nowrap">{m.createdAt.toLocaleString("en-KE", { timeZone: "Africa/Nairobi", dateStyle: "short", timeStyle: "short" })}</td>
                    <td className="whitespace-nowrap font-mono text-xs">{formatKePhone(m.toPhone)}</td>
                    <td className="max-w-md">{m.body}{m.error && <div className="mt-1 text-xs text-red-700">{m.error}</div>}</td>
                    <td><span className={`rounded px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[m.status]}`}>{STATUS_LABEL[m.status]}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {can(role, MANAGE_ROLES) && (
        <Card title="Settings">
          <ActionForm keepValues action={saveSmsSettings} submitLabel="Save" className="space-y-4">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="confirmations" defaultChecked={tenant.smsPaymentConfirmations} className="h-4 w-4" />
              Text parents when a payment is receipted (M-Pesa, cash and bank)
            </label>
            <label className="block space-y-1">
              <span className="text-sm font-medium text-stone-700">Payment confirmation message</span>
              <textarea name="paymentTemplate" rows={3} defaultValue={d.paymentTemplate} className={inputCls} />
              <span className="block text-xs text-stone-500">Fields: {"{school} {parent} {student} {first} {adm} {amount} {receipt} {balance} {paybill}"}</span>
            </label>
          </ActionForm>
          {d.ledger.length > 0 && (
            <div className="mt-6 text-sm">
              <div className="mb-1 font-medium text-stone-700">Recent top-ups</div>
              <ul className="space-y-1 text-stone-600">
                {d.ledger.map((l) => <li key={l.id}>+{l.delta.toLocaleString()} · {l.reason} · {l.createdAt.toLocaleDateString("en-KE", { timeZone: "Africa/Nairobi" })}</li>)}
              </ul>
            </div>
          )}
        </Card>
      )}
    </>
  );
}
