import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma, withSystem } from "@/lib/db";
import { brandingUrls } from "@/lib/branding";
import { ActionForm } from "@/components/ActionForm";
import { InstitutionHeader } from "@/components/InstitutionHeader";
import { InstitutionProfileFields } from "@/components/InstitutionProfileFields";
import { Card, PageHeader } from "@/components/ui";
import { addTenantSmsCredits, resetSchoolUserPassword, saveTenantSms, savePlatformProfile } from "../actions";
import { creditBalance, starterCredits } from "@/lib/sms/credits";
import { inputCls } from "@/components/ui";
import { requirePlatformAdmin } from "@/lib/school";
import { btnSecondaryCls } from "@/components/ui";
import { formatKePhone } from "@/lib/phone";

export default async function EditTenantPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePlatformAdmin();
  const { id } = await params;
  const tenant = await prisma.tenant.findUnique({ where: { id } });
  if (!tenant) notFound();
  const brand = await withSystem((tx) => brandingUrls(tx, tenant));
  const managers = await withSystem((tx) =>
    tx.membership.findMany({ where: { tenantId: tenant.id, role: { in: ["OWNER", "ADMIN"] } }, include: { user: true }, orderBy: { role: "asc" } }),
  );

  const sms = await withSystem(async (tx) => ({
    balance: await creditBalance(tx, tenant.id),
    sentThisMonth: await tx.smsMessage.aggregate({
      where: { tenantId: tenant.id, status: { in: ["SENT", "DELIVERED"] }, createdAt: { gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1) } },
      _sum: { segments: true },
    }),
  }));

  return (
    <>
      <div className="mb-2 text-sm"><Link href="/tenants" className="text-brand-700 hover:underline">← Institutions</Link></div>
      <PageHeader title={tenant.name} description={`Code ${tenant.slug}. The letterhead printed on its receipts and statements.`} />
      <Card title="Preview" className="mb-6">
        <div className="mx-auto max-w-2xl rounded-md border border-stone-200 bg-white p-6">
          <InstitutionHeader tenant={tenant} sealUrl={brand.sealUrl} logoUrl={brand.logoUrl}>
            <div className="text-base font-bold">Official receipt</div>
            <div className="font-mono text-lg font-bold">RCT-2027-00001</div>
          </InstitutionHeader>
        </div>
      </Card>
      <Card title="Owners and admins" className="mb-6">
        <p className="mb-4 text-sm text-stone-600">If an owner is locked out, reset their password here. They choose their own at the next sign-in.</p>
        <ul className="divide-y divide-stone-100 text-sm">
          {managers.map((m) => (
            <li key={m.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
              <div>
                <div className="font-medium">{m.user.name} <span className="text-xs font-normal text-stone-500">{m.role.toLowerCase()}</span></div>
                <div className="text-stone-600">{m.user.email ?? formatKePhone(m.user.phone)}</div>
              </div>
              <ActionForm action={resetSchoolUserPassword} submitLabel="Reset password" className="flex max-w-md flex-col items-end gap-1" buttonClassName={`${btnSecondaryCls} px-3 py-1 text-xs`}>
                <input type="hidden" name="membershipId" value={m.id} />
              </ActionForm>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="SMS add-on" className="mb-6">
        <p className="mb-4 text-sm text-stone-600">
          Balance <strong>{sms.balance.toLocaleString()}</strong> credits · {(sms.sentThisMonth._sum.segments ?? 0).toLocaleString()} used this month.
          {!tenant.smsStarterGranted && ` Switching on for the first time adds ${starterCredits()} free credits.`}
        </p>
        <ActionForm keepValues action={saveTenantSms} submitLabel="Save SMS settings" className="mb-6 flex flex-wrap items-end gap-4">
          <input type="hidden" name="tenantId" value={tenant.id} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="enabled" defaultChecked={tenant.smsEnabled} className="h-4 w-4" />
            SMS switched on
          </label>
          <label className="block space-y-1">
            <span className="text-sm font-medium text-stone-700">Approved sender name</span>
            <input name="senderId" defaultValue={tenant.smsSenderId ?? ""} placeholder="Shared Ada sender" className={`${inputCls} w-48`} />
          </label>
        </ActionForm>
        <ActionForm action={addTenantSmsCredits} submitLabel="Add credits" className="flex flex-wrap items-end gap-4">
          <input type="hidden" name="tenantId" value={tenant.id} />
          <label className="block space-y-1">
            <span className="text-sm font-medium text-stone-700">Credits</span>
            <input name="credits" inputMode="numeric" placeholder="5000" className={`${inputCls} w-32`} />
          </label>
          <label className="block space-y-1">
            <span className="text-sm font-medium text-stone-700">Note</span>
            <input name="note" placeholder="Paid via M-Pesa SKL3X9…" className={`${inputCls} w-64`} />
          </label>
        </ActionForm>
      </Card>
      <Card title="Details">
        <ActionForm keepValues action={savePlatformProfile} submitLabel="Save" className="space-y-6">
          <input type="hidden" name="tenantId" value={tenant.id} />
          <InstitutionProfileFields current={tenant} sealUrl={brand.sealUrl} logoUrl={brand.logoUrl} />
        </ActionForm>
      </Card>
    </>
  );
}
