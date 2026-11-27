import { notFound } from "next/navigation";
import { LoginForm } from "@/components/LoginForm";
import { currentTenant } from "@/lib/school";
import { withTenant } from "@/lib/db";
import { brandingUrls } from "@/lib/branding";
import { labelsFor } from "@/lib/terms";

export default async function SchoolLogin({ searchParams }: { searchParams: Promise<{ suspended?: string; expired?: string }> }) {
  const tenant = await currentTenant();
  if (!tenant) notFound();
  const { suspended, expired } = await searchParams;
  const brand = await withTenant(tenant.id, (tx) => brandingUrls(tx, tenant));
  const word = labelsFor(tenant.kind).institution;
  return (
    <LoginForm
      title={tenant.name}
      imageUrl={brand.sealUrl ?? brand.logoUrl}
      motto={tenant.motto}
      address={tenant.address}
      heading="Sign in to Ada"
      intro={`Use the email or phone number your ${word} registered for you.`}
      notice={
        suspended || tenant.status === "SUSPENDED"
          ? `This ${word}'s account is suspended. Contact support.`
          : expired
            ? "You were signed out because your password was changed. Sign in again."
            : undefined
      }
      forgotHelp={`Ask your ${word}'s owner or administrator. They can reset it under Staff & access and give you a temporary password.`}
    />
  );
}
