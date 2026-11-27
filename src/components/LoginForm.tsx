"use client";

import "@fontsource-variable/schibsted-grotesk";
import "@fontsource/kalam/400.css";
import "./login.css";
import { useActionState, useEffect, useState } from "react";
import { loginAction, type LoginState } from "@/lib/auth-actions";
import { PRODUCT_NAME } from "@/lib/brand";

/**
 * Sign-in page: a carbon-blue "receipt book" cover with the institution's crest on the left,
 * the form on plain paper on the right. On phones the cover shrinks to a header band.
 */
export function LoginForm({
  title,
  subtitle,
  motto,
  address,
  notice,
  redirectTo = "/dashboard",
  imageUrl,
  forgotHelp,
  heading = "Sign in",
  intro,
}: {
  title: string; // institution name (or "Platform admin")
  subtitle?: string; // small line under the name, e.g. "Fees office"
  motto?: string | null;
  address?: string | null;
  imageUrl?: string | null;
  notice?: string;
  redirectTo?: string;
  forgotHelp?: string;
  heading?: string;
  intro?: string;
}) {
  const [state, action, pending] = useActionState<LoginState, FormData>(loginAction, null);
  const [show, setShow] = useState(false);

  // Full page load (not a client transition) so the request goes through the subdomain middleware.
  useEffect(() => {
    if (state?.redirectTo) window.location.assign(state.redirectTo);
  }, [state]);
  const busy = pending || Boolean(state?.redirectTo);

  return (
    <main className="login grid min-h-screen bg-paper font-display text-ink lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      {/* Cover */}
      <section className="login-cover relative flex flex-col justify-between overflow-hidden bg-carbon px-6 py-6 text-white sm:px-10 lg:py-10">
        <a href="/" className="relative z-10 flex items-center gap-2 text-lg font-extrabold tracking-[-0.04em] text-white/90 hover:text-white">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/ada-mark.svg" alt="" width={26} height={26} />
          {PRODUCT_NAME}
        </a>

        <div className="relative z-10 flex items-center gap-4 py-8 lg:block lg:py-0">
          {imageUrl && (
            <div className="grid h-16 w-16 shrink-0 place-items-center rounded-xl bg-white p-2 shadow-[6px_6px_0_var(--color-dup)] lg:h-28 lg:w-28 lg:rounded-2xl lg:p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imageUrl} alt={`${title} crest`} className="h-full w-full object-contain" />
            </div>
          )}
          <div className="min-w-0 lg:mt-8">
            <h1 className="text-2xl font-extrabold leading-[1.02] tracking-[-0.03em] text-balance lg:text-[clamp(2.4rem,4vw,3.6rem)]">{title}</h1>
            {motto && <p className="mt-2 font-hand text-lg text-dup lg:mt-4 lg:text-2xl">{motto}</p>}
            {subtitle && <p className="mt-1 text-sm text-white/70 lg:mt-4 lg:text-base">{subtitle}</p>}
          </div>
        </div>

        <p className="relative z-10 hidden max-w-[34ch] text-sm leading-relaxed text-white/60 lg:block">
          {address ? <>{address}<br /></> : null}
          Fees, payments and receipts, kept by {PRODUCT_NAME}.
        </p>
      </section>

      {/* Form */}
      <section className="flex items-start justify-center px-6 py-10 sm:px-10 lg:items-center">
        <div className="w-full max-w-[22rem]">
          <h2 className="text-3xl font-bold tracking-[-0.025em]">{heading}</h2>
          {intro && <p className="mt-2 text-[0.95rem] leading-relaxed text-ink/65">{intro}</p>}

          <form action={action} className="mt-8 space-y-5">
            <input type="hidden" name="redirectTo" value={redirectTo} />
            {notice && <p className="rounded-md border border-trip bg-trip/40 px-3 py-2.5 text-sm">{notice}</p>}
            {state?.error && (
              <p role="alert" className="rounded-md border border-margin/30 bg-margin/5 px-3 py-2.5 text-sm text-margin">
                {state.error}
              </p>
            )}

            <label className="block">
              <span className="text-sm font-semibold">Email or phone</span>
              <input name="identifier" required autoComplete="username" inputMode="email" className="login-input mt-1.5" />
            </label>

            <label className="block">
              <span className="text-sm font-semibold">Password</span>
              <span className="relative mt-1.5 block">
                <input name="password" type={show ? "text" : "password"} required autoComplete="current-password" className="login-input pr-16" />
                <button
                  type="button"
                  onClick={() => setShow((s) => !s)}
                  aria-pressed={show}
                  className="absolute inset-y-1 right-1 rounded px-2.5 text-sm font-medium text-carbon hover:bg-carbon/5"
                >
                  {show ? "Hide" : "Show"}
                </button>
              </span>
            </label>

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-md bg-carbon px-4 py-3 text-base font-semibold text-white shadow-[4px_4px_0_var(--color-dup)] transition hover:bg-carbon-deep active:translate-x-[2px] active:translate-y-[2px] active:shadow-[2px_2px_0_var(--color-dup)] disabled:opacity-60"
            >
              {busy ? "Signing in…" : "Sign in"}
            </button>
          </form>

          {forgotHelp && (
            <details className="mt-6 border-t border-ink/10 pt-5 text-sm text-ink/70">
              <summary className="cursor-pointer font-medium text-carbon hover:underline">Forgot your password?</summary>
              <p className="mt-2 leading-relaxed">{forgotHelp}</p>
            </details>
          )}
        </div>
      </section>
    </main>
  );
}
