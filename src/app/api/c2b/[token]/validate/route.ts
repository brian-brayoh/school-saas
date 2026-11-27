import { checkDarajaIp } from "@/lib/safaricom-ips";

export const runtime = "nodejs";

/** Registered with ResponseType "Completed": we accept every payment and sort it out on confirmation. */
export async function POST(req: Request) {
  if (!checkDarajaIp(req.headers).allowed) return Response.json({ ResultCode: 1, ResultDesc: "Rejected" }, { status: 403 });
  return Response.json({ ResultCode: 0, ResultDesc: "Accepted" });
}
