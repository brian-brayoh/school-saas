import { after } from "next/server";
import { dispatchQueued } from "./index";

/**
 * Send queued SMS after the current request has responded, so the bursar's
 * screen or Safaricom's callback never waits on the SMS provider.
 * Kept apart from ./index so scripts (seed, demo data) never import next/server.
 */
export function scheduleSmsDispatch() {
  try {
    after(async () => {
      try { await dispatchQueued({ limit: 400 }); } catch (e) { console.error("[sms] dispatch failed", e); }
    });
  } catch {
    // outside a request: the cron sweep or "Send queued now" picks them up
  }
}
