"use client";

import "@fontsource-variable/schibsted-grotesk";
import "./login.css";
import { useActionState, useState } from "react";
import { createPlatformOwner } from "@/lib/platform-setup-actions";
import type { FormState } from "@/components/ActionForm";
import { PRODUCT_NAME } from "@/lib/brand";

/** One-time platform owner sign-up. Same look as the sign-in page. */
export function SetupForm({ open }: { open: boolean }) {
  const [state, action, pending] = useActionState<FormState, FormData>(createPlatformOwner, null);
  const [show, setShow] = useState(false);
  const done = Boolean(state?.ok);

  return (
    <main className="login grid min-h-screen bg-paper font-display text-ink lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <section className="login-cover relative flex flex-col justify-between overflow-hidden bg-carbon px-6 py-6 text-white sm:px-10 lg:py-10">
        <a href="/" className="relative z-10 flex items-center gap-2 text-lg font-extrabold tracking-[-0.04em] text-white/90 hover:text-white">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/ada-mark.svg" alt="" width={26} height={26} />
          {PRODUCT_NAME}
        </a>
        <div className="relative z-10 py-8 lg:py-0">
          <h1 className="text-2xl font-extrabold leading-[1.02] tracking-[-0.03em] lg:text-[clamp(2.4rem,4vw,3.6rem)]">Platform setup</h1>
          <p className="mt-2 text-sm text-white/70 lg:mt-4 lg:text-base">Create the owner account that runs {PRODUCT_NAME}. This page works once.</p>
        </div>
        <p className="relative z-10 hidden text-sm text-white/60 lg:block">After this, new admins are added from inside the platform.</p>
      </section>

      <section className="flex items-start justify-center px-6 py-10 sm:px-10 lg:items-center">
        <div className="w-full max-w-[22rem]">
          {!open ? (
            <>
              <h2 className="text-3xl font-bold tracking-[-0.025em]">Setup is closed</h2>
              <p className="mt-2 text-[0.95rem] leading-relaxed text-ink/65">The platform owner account already exists. Sign in instead.</p>
              <a href="/login" className="mt-8 block w-full rounded-md bg-carbon px-4 py-3 text-center text-base font-semibold text-white shadow-[4px_4px_0_var(--color-dup)] hover:bg-carbon-deep">Go to sign in</a>
            </>
          ) : done ? (
            <>
              <h2 className="text-3xl font-bold tracking-[-0.025em]">You're set up</h2>
              <p className="mt-2 text-[0.95rem] leading-relaxed text-ink/65">{state?.ok}</p>
              <a href="/login" className="mt-8 block w-full rounded-md bg-carbon px-4 py-3 text-center text-base font-semibold text-white shadow-[4px_4px_0_var(--color-dup)] hover:bg-carbon-deep">Sign in</a>
            </>
          ) : (
            <>
              <h2 className="text-3xl font-bold tracking-[-0.025em]">Create the owner account</h2>
              <p className="mt-2 text-[0.95rem] leading-relaxed text-ink/65">You'll use this email and password at admin sign-in.</p>
              <form action={action} className="mt-8 space-y-5">
                {state?.error && (
                  <p role="alert" className="rounded-md border border-margin/30 bg-margin/5 px-3 py-2.5 text-sm text-margin">{state.error}</p>
                )}
                <label className="block">
                  <span className="text-sm font-semibold">Your name</span>
                  <input name="name" required autoComplete="name" className="login-input mt-1.5" />
                </label>
                <label className="block">
                  <span className="text-sm font-semibold">Email</span>
                  <input name="email" type="email" required autoComplete="username" className="login-input mt-1.5" />
                </label>
                <label className="block">
                  <span className="text-sm font-semibold">Password</span>
                  <span className="relative mt-1.5 block">
                    <input name="password" type={show ? "text" : "password"} required minLength={10} autoComplete="new-password" className="login-input pr-16" />
                    <button type="button" onClick={() => setShow((s) => !s)} aria-pressed={show} className="absolute inset-y-1 right-1 rounded px-2.5 text-sm font-medium text-carbon hover:bg-carbon/5">
                      {show ? "Hide" : "Show"}
                    </button>
                  </span>
                  <span className="mt-1 block text-xs text-ink/55">At least 10 characters. A short sentence works well.</span>
                </label>
                <label className="block">
                  <span className="text-sm font-semibold">Confirm password</span>
                  <input name="confirm" type={show ? "text" : "password"} required autoComplete="new-password" className="login-input mt-1.5" />
                </label>
                <label className="block">
                  <span className="text-sm font-semibold">Setup code</span>
                  <input name="code" required autoComplete="off" spellCheck={false} className="login-input mt-1.5" />
                  <span className="mt-1 block text-xs text-ink/55">The PLATFORM_SETUP_CODE set on the server.</span>
                </label>
                <button type="submit" disabled={pending} className="w-full rounded-md bg-carbon px-4 py-3 text-base font-semibold text-white shadow-[4px_4px_0_var(--color-dup)] transition hover:bg-carbon-deep disabled:opacity-60">
                  {pending ? "Creating…" : "Create owner account"}
                </button>
              </form>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
