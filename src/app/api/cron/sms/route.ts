import { dispatchQueued } from "@/lib/sms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Safety net: sends anything still queued (Vercel Cron calls this with CRON_SECRET). */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Forbidden", { status: 403 });
  const r = await dispatchQueued({ limit: 1000 });
  return Response.json(r);
}
