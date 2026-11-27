import { clientIp } from "@/lib/throttle";

/**
 * Addresses Safaricom's Daraja servers send callbacks from, as published in
 * community Daraja docs. Safaricom changes these occasionally, so:
 *   MPESA_IP_CHECK = "log" (default): accept, but log any callback from elsewhere
 *                    "enforce": reject callbacks from anywhere else
 *                    "off":     no check
 *   MPESA_ALLOWED_IPS = extra addresses, comma-separated (e.g. a new range from Safaricom support)
 * Run in "log" mode first and confirm real payments show no warnings before enforcing.
 */
const DARAJA_IPS = [
  "196.201.214.200", "196.201.214.206", "196.201.213.114", "196.201.214.207",
  "196.201.214.208", "196.201.213.44", "196.201.212.127", "196.201.212.138",
  "196.201.212.129", "196.201.212.136", "196.201.212.74", "196.201.212.69",
];

export type IpCheck = { allowed: boolean; ip: string; mode: "off" | "log" | "enforce" };

export function checkDarajaIp(headers: Headers): IpCheck {
  const raw = (process.env.MPESA_IP_CHECK ?? "log").trim().toLowerCase();
  const mode: IpCheck["mode"] = raw === "enforce" || raw === "off" ? raw : "log";
  const ip = clientIp(headers);
  if (mode === "off") return { allowed: true, ip, mode };
  const extra = (process.env.MPESA_ALLOWED_IPS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const known = DARAJA_IPS.includes(ip) || extra.includes(ip);
  if (!known) console.warn(`[c2b] callback from unlisted address ${ip} (MPESA_IP_CHECK=${mode})`);
  return { allowed: known || mode === "log", ip, mode };
}
