import { notFound } from "next/navigation";
import { LoginForm } from "@/components/LoginForm";
import { currentHost } from "@/lib/school";
import { setupIsOpen } from "@/lib/platform-setup";

export const dynamic = "force-dynamic";

export default async function PlatformLogin() {
  if ((await currentHost()).area !== "admin") notFound();
  const open = await setupIsOpen();
  return (
    <LoginForm
      title="Platform admin"
      subtitle="Schools, institutes and universities on Ada"
      intro="For the Ada team only."
      redirectTo="/tenants"
      notice={open ? "No owner account exists yet. Create it at /setup first." : undefined}
      forgotHelp="Another platform admin can reset it. If you are the only one, see 'Locked out of the platform admin' in the README."
    />
  );
}
