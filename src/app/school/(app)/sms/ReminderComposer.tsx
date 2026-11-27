"use client";

import { startTransition, useActionState, useMemo, useState, type FormEvent } from "react";
import { composeReminder, type ComposeState } from "./actions";
import { btnCls, btnSecondaryCls, inputCls, Notice } from "@/components/ui";
import { PLACEHOLDERS, smsInfo } from "@/lib/sms/text";

type Option = { value: string; label: string };

export function ReminderComposer({ terms, currentTermId, scopes, defaultBody, studentsWord }: {
  terms: Option[];
  currentTermId: string;
  scopes: Option[];
  defaultBody: string;
  studentsWord: string;
}) {
  const [state, action, pending] = useActionState<ComposeState, FormData>(composeReminder, null);
  const [body, setBody] = useState(defaultBody);
  const [onlyOwing, setOnlyOwing] = useState(true);
  const draft = useMemo(() => smsInfo(body), [body]);

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    fd.set("intent", submitter?.value ?? "preview");
    if (submitter?.value === "send" && state?.preview && !window.confirm(`Send ${state.preview.count} SMS using ${state.preview.credits} credits?`)) return;
    startTransition(() => action(fd));
  };

  const p = state?.preview;
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block space-y-1">
          <span className="text-sm font-medium text-stone-700">Term</span>
          <select name="termId" defaultValue={currentTermId} className={inputCls}>
            {terms.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </label>
        <label className="block space-y-1">
          <span className="text-sm font-medium text-stone-700">Who</span>
          <select name="scope" defaultValue="" className={inputCls}>
            <option value="">Everyone enrolled</option>
            {scopes.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </label>
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="onlyOwing" checked={onlyOwing} onChange={(e) => setOnlyOwing(e.target.checked)} className="h-4 w-4" />
          Only parents of {studentsWord} with a balance
        </label>
        {onlyOwing && (
          <label className="block space-y-1">
            <span className="text-sm font-medium text-stone-700">Owing at least (KES)</span>
            <input name="min" inputMode="numeric" placeholder="Any amount" className={`${inputCls} w-40`} />
          </label>
        )}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="allGuardians" className="h-4 w-4" />
          Text every guardian (not just the main one)
        </label>
      </div>

      <label className="block space-y-1">
        <span className="text-sm font-medium text-stone-700">Closing date (fills {"{date}"})</span>
        <input name="date" placeholder="e.g. Friday 5th December" className={`${inputCls} max-w-xs`} />
      </label>

      <label className="block space-y-1">
        <span className="text-sm font-medium text-stone-700">Message</span>
        <textarea name="body" rows={4} value={body} onChange={(e) => setBody(e.target.value)} className={inputCls} />
        <span className="block text-xs text-stone-500">
          Template: {draft.length} characters, about {draft.segments} SMS before the fields are filled in
          {draft.encoding === "UCS-2" && <strong className="text-amber-700"> · contains emoji or special characters, so each SMS holds only 70 characters</strong>}
        </span>
      </label>
      <details className="text-xs text-stone-600">
        <summary className="cursor-pointer font-medium text-brand-700">Fields you can use</summary>
        <ul className="mt-2 grid gap-1 sm:grid-cols-2">
          {Object.entries(PLACEHOLDERS).filter(([k]) => k !== "amount" && k !== "receipt").map(([k, v]) => (
            <li key={k}><code className="rounded bg-stone-100 px-1">{`{${k}}`}</code> {v}</li>
          ))}
        </ul>
      </details>

      {p && <input type="hidden" name="confirmCount" value={p.count} />}

      <div className="flex flex-wrap gap-2">
        <button type="submit" value="preview" disabled={pending} className={btnSecondaryCls}>{pending ? "Working…" : p ? "Refresh preview" : "Preview"}</button>
        {p && p.count > 0 && (
          <button type="submit" value="send" disabled={pending || p.credits > p.balance} className={btnCls}>
            Send to {p.count.toLocaleString()} parent{p.count === 1 ? "" : "s"}
          </button>
        )}
      </div>

      {state?.error && <Notice tone="error">{state.error}</Notice>}
      {state?.ok && <Notice tone="success">{state.ok}</Notice>}
      {p && !state?.ok && (
        <div className="rounded-md border border-stone-200 bg-stone-50 p-4 text-sm">
          <div className="flex flex-wrap gap-x-6 gap-y-1">
            <span><strong>{p.count.toLocaleString()}</strong> SMS to parents of <strong>{p.students.toLocaleString()}</strong> {studentsWord}</span>
            <span>Uses <strong>{p.credits.toLocaleString()}</strong> credits of <strong>{p.balance.toLocaleString()}</strong></span>
            {p.skippedNoPhone > 0 && <span className="text-amber-700">{p.skippedNoPhone} skipped: no guardian phone</span>}
          </div>
          {p.credits > p.balance && <p className="mt-2 text-red-700">Not enough credit. Top up, or narrow the list.</p>}
          {p.samples.length > 0 && (
            <ul className="mt-3 space-y-2">
              {p.samples.map((s, i) => (
                <li key={i} className="rounded border border-stone-200 bg-white p-3">
                  <div className="mb-1 text-xs text-stone-500">To 0{s.to.slice(3)} · {s.segments} SMS</div>
                  <div className="whitespace-pre-wrap">{s.body}</div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </form>
  );
}
