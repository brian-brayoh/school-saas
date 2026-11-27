import { timingSafeEqual, createHash } from "node:crypto";
import { recordDelivery } from "@/lib/sms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Africa's Talking delivery reports. Set this URL in the AT dashboard
 * (SMS → SMS Callback URLs → Delivery Reports):
 *   https://ada.<your domain>/api/sms/delivery?token=<SMS_CALLBACK_TOKEN>
 */
export async function POST(req: Request) {
  const expected = (process.env.SMS_CALLBACK_TOKEN ?? "").trim();
  const given = new URL(req.url).searchParams.get("token") ?? "";
  const h = (s: string) => createHash("sha256").update(s).digest();
  if (!expected || !timingSafeEqual(h(given), h(expected))) return new Response("Forbidden", { status: 403 });

  let id = "", status = "", failureReason: string | null = null;
  const type = req.headers.get("content-type") ?? "";
  try {
    if (type.includes("application/json")) {
      const j = (await req.json()) as Record<string, string>;
      ({ id = "", status = "" } = j);
      failureReason = j.failureReason ?? null;
    } else {
      const f = await req.formData();
      id = String(f.get("id") ?? "");
      status = String(f.get("status") ?? "");
      failureReason = (f.get("failureReason") as string | null) ?? null;
    }
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  if (id && status) await recordDelivery(id, status, failureReason);
  return new Response("OK");
}
