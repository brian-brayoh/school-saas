import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SetupForm } from "@/components/SetupForm";
import { currentHost } from "@/lib/school";
import { setupIsOpen } from "@/lib/platform-setup";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Platform setup", robots: { index: false } };

export default async function PlatformSetup() {
  if ((await currentHost()).area !== "admin") notFound();
  return <SetupForm open={await setupIsOpen()} />;
}
