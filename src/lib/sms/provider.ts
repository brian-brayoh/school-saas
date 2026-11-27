/**
 * SMS providers: Celcom Africa, Africa's Talking, and a "log" provider that sends nothing.
 *
 * Env:
 *   SMS_PROVIDER        "celcom" | "africastalking" (default: whichever has keys set)
 *   CELCOM_API_KEY, CELCOM_PARTNER_ID, CELCOM_SHORTCODE (your sender ID, e.g. the trial "TEXTME" or your own)
 *   AT_USERNAME ("sandbox" for tests), AT_API_KEY
 *   SMS_DEFAULT_SENDER  shared sender for schools without their own
 *   SMS_TEST_NUMBERS    comma-separated numbers (2547…) that may receive REAL texts from
 *                       your computer or the demo school, e.g. your own phone
 *
 * Safety: real texts go to any number only from production and never for the demo
 * school. Anywhere else, only SMS_TEST_NUMBERS get real texts; the rest are logged.
 */

export type SendResult =
  | { ok: true; providerMessageId: string | null; costCents: bigint; status: "SENT" | "DELIVERED" }
  | { ok: false; error: string; retryable: boolean };

export type Provider = {
  name: "celcom" | "africastalking-live" | "africastalking-sandbox" | "log";
  send(to: string, message: string, from: string | null): Promise<SendResult>;
};

const DEMO_SLUGS = new Set(["demo"]);

export function providerFor(tenantSlug: string): Provider {
  const real = realProvider();
  if (!real) return logProvider;
  const fullyLive = real.name !== "africastalking-sandbox" && process.env.NODE_ENV === "production" && !DEMO_SLUGS.has(tenantSlug);
  if (fullyLive || real.name === "africastalking-sandbox") return real;
  // Dev or demo school: only your own test numbers get real texts.
  const allowed = new Set((process.env.SMS_TEST_NUMBERS ?? "").split(",").map((n) => n.trim()).filter(Boolean));
  return {
    name: real.name,
    send: (to, message, from) => (allowed.has(to) ? real.send(to, message, from) : logProvider.send(to, message, from)),
  };
}

function realProvider(): Provider | null {
  const choice = (process.env.SMS_PROVIDER ?? "").trim().toLowerCase();
  const celcom = { key: (process.env.CELCOM_API_KEY ?? "").trim(), partner: (process.env.CELCOM_PARTNER_ID ?? "").trim(), shortcode: (process.env.CELCOM_SHORTCODE ?? "").trim() };
  const at = { username: (process.env.AT_USERNAME ?? "").trim(), key: (process.env.AT_API_KEY ?? "").trim() };
  const hasCelcom = Boolean(celcom.key && celcom.partner && celcom.shortcode);
  const hasAt = Boolean(at.username && at.key);
  if ((choice === "celcom" || (!choice && hasCelcom)) && hasCelcom) return celcomAfrica(celcom.key, celcom.partner, celcom.shortcode);
  if ((choice === "africastalking" || (!choice && hasAt)) && hasAt) return africasTalking(at.username, at.key, at.username !== "sandbox");
  return null;
}

const logProvider: Provider = {
  name: "log",
  async send(to, message) {
    if (process.env.NODE_ENV !== "production") console.info(`[sms:log] → ${to}: ${message}`);
    return { ok: true, providerMessageId: null, costCents: 0n, status: "DELIVERED" };
  },
};

function africasTalking(username: string, apiKey: string, live: boolean): Provider {
  const url = live ? "https://api.africastalking.com/version1/messaging" : "https://api.sandbox.africastalking.com/version1/messaging";
  return {
    name: live ? "africastalking-live" : "africastalking-sandbox",
    async send(to, message, from) {
      const body = new URLSearchParams({ username, to: `+${to}`, message });
      if (from && live) body.set("from", from); // the sandbox only accepts its own senders
      let res: Response;
      try {
        res = await fetch(url, {
          method: "POST",
          headers: { apiKey, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
          body,
          signal: AbortSignal.timeout(15_000),
        });
      } catch (e) {
        return { ok: false, error: `Network error: ${(e as Error).message}`.slice(0, 200), retryable: true };
      }
      const text = await res.text();
      if (!res.ok) return { ok: false, error: `Africa's Talking ${res.status}: ${text}`.slice(0, 300), retryable: res.status >= 500 };

      try {
        const data = JSON.parse(text) as { SMSMessageData?: { Message?: string; Recipients?: { statusCode: number; status: string; messageId: string; cost: string }[] } };
        const r = data.SMSMessageData?.Recipients?.[0];
        if (!r) return { ok: false, error: data.SMSMessageData?.Message ?? "No recipient in the response", retryable: false };
        // 100 Processed, 101 Sent, 102 Queued. Anything else is a rejection (bad number, no balance, blacklisted…).
        if (![100, 101, 102].includes(r.statusCode)) return { ok: false, error: r.status, retryable: false };
        return { ok: true, providerMessageId: r.messageId || null, costCents: parseCost(r.cost), status: "SENT" };
      } catch {
        return { ok: false, error: `Unreadable response: ${text}`.slice(0, 300), retryable: false };
      }
    },
  };
}

/** "KES 0.8000" → 80n */
function parseCost(cost: string | undefined): bigint {
  const m = /([\d.]+)/.exec(cost ?? "");
  return m ? BigInt(Math.round(Number(m[1]) * 100)) : 0n;
}

/** Celcom Africa: https://celcomafrica.com/developers */
function celcomAfrica(apikey: string, partnerID: string, defaultShortcode: string): Provider {
  const FAILED: Record<number, string> = {
    1001: "Invalid sender ID", 1002: "Network not allowed", 1003: "Invalid mobile number", 1004: "Celcom account is out of credit",
    1005: "Celcom system error", 1006: "Invalid Celcom credentials", 1007: "Celcom system error", 4090: "Celcom internal error",
    4091: "No Celcom partner ID set", 4092: "No Celcom API key set",
  };
  return {
    name: "celcom",
    async send(to, message, from) {
      let res: Response;
      try {
        res = await fetch("https://isms.celcomafrica.com/api/services/sendsms/", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ apikey, partnerID, mobile: to, message, shortcode: from || defaultShortcode, pass_type: "plain" }),
          signal: AbortSignal.timeout(15_000),
        });
      } catch (e) {
        return { ok: false, error: `Network error: ${(e as Error).message}`.slice(0, 200), retryable: true };
      }
      const text = await res.text();
      if (!res.ok) return { ok: false, error: `Celcom ${res.status}: ${text}`.slice(0, 300), retryable: res.status >= 500 };
      try {
        const data = JSON.parse(text) as { responses?: Record<string, unknown>[] } & Record<string, unknown>;
        const r = data.responses?.[0] ?? data;
        const code = Number(r["response-code"] ?? r["respose-code"] ?? r["code"]); // their docs spell it "respose-code"
        if (code === 200) return { ok: true, providerMessageId: r["messageid"] != null ? String(r["messageid"]) : null, costCents: 0n, status: "SENT" };
        const desc = String(r["response-description"] ?? FAILED[code] ?? text);
        return { ok: false, error: `${FAILED[code] ?? "Rejected"} (${code}): ${desc}`.slice(0, 300), retryable: code === 4090 || code === 1005 || code === 1007 };
      } catch {
        return { ok: false, error: `Unreadable Celcom response: ${text}`.slice(0, 300), retryable: false };
      }
    },
  };
}
