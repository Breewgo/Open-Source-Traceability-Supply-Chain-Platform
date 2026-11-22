"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ErrorText } from "@/components/ui";
import {
  EMPLOYEE_CATEGORIES,
  MAX_MESSAGE,
  categoryLabel,
  fetchMyHelpRequests,
  fetchMyRecentItems,
  submitHelpRequest,
  validateHelpRequest,
  shortItemId,
  shortWhen,
  type HelpRequest,
  type RecentItem,
} from "@/lib/reports";

// Field app → Help (#11): quick answers, and a form to tell an admin about a
// mistake (only admins can change data that's already been saved). Requests show
// up for admins under Reports → Employees.

const QUESTIONS = [
  {
    q: "How do I scan a batch?",
    a: "On the QR tab, choose a trace type, scan the parent (like a truck), then scan each item that goes in it. Check the summary and press Submit. If the camera won't work, use \"Enter ID manually\".",
  },
  {
    q: "What if I have no signal?",
    a: "Keep scanning. Your batch is saved on this phone, and submitted batches upload by themselves when you're back online. History shows anything still waiting, and Settings has Sync now.",
  },
  {
    q: "I scanned the wrong item. Can I undo it?",
    a: "Before you submit, remove it from the batch summary. Once a batch is submitted, only an admin can fix it: use the form below, pick the item, and say what went wrong.",
  },
  {
    q: "I forgot my password.",
    a: "Sign out, then press \"Forgot password?\" on the login screen. You'll get an email with a link to set a new one.",
  },
];

const field = "w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-base font-normal text-gray-900";
const empty = { category: "", itemId: "", message: "" };

export default function HelpView({
  client,
  userId,
  online,
  onBack,
}: {
  client: SupabaseClient;
  userId: string;
  online: boolean;
  onBack: () => void;
}) {
  const id = useId();
  const [form, setForm] = useState(empty);
  const [errors, setErrors] = useState<Partial<Record<"category" | "message" | "form", string>>>({});
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  const [recent, setRecent] = useState<RecentItem[]>([]);
  const [requests, setRequests] = useState<HelpRequest[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const sendingRef = useRef(false); // state updates a render late; this stops a fast double tap
  const headingRef = useRef<HTMLHeadingElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  // Opening Help swaps the whole screen, so start keyboard and screen reader users at its title.
  useEffect(() => headingRef.current?.focus(), []);

  const load = useCallback(async () => {
    try {
      const [items, mine] = await Promise.all([fetchMyRecentItems(client, userId), fetchMyHelpRequests(client)]);
      setRecent(items);
      setRequests(mine);
      setLoadError("");
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, [client, userId]);

  useEffect(() => {
    if (!online) return;
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [online, load]);

  const set = (key: keyof typeof empty, value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined, form: undefined }));
    setNotice("");
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (sendingRef.current) return;
    const problems = validateHelpRequest(form);
    if (Object.keys(problems).length) {
      setErrors(problems);
      // Start at the first thing to fix, so the errors aren't all read out at once.
      formRef.current?.querySelector<HTMLElement>(problems.category ? "input[type=radio]" : "textarea")?.focus();
      return;
    }
    sendingRef.current = true;
    setErrors({}); // a retry that works shouldn't still show the last failure
    setNotice("");
    setSending(true);
    try {
      await submitHelpRequest(client, { category: form.category, message: form.message, itemId: form.itemId || null });
      setForm(empty);
      setNotice("Sent. An admin will take a look.");
      await load();
    } catch (err) {
      setErrors({ form: err instanceof Error ? err.message : String(err) });
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  return (
    <section className="flex flex-col gap-5">
      <div>
        <button type="button" onClick={onBack} disabled={sending} className="mb-1 text-sm font-semibold text-primary disabled:opacity-50">
          <span aria-hidden="true">←</span> Back
        </button>
        <p className="text-xs font-medium text-gray-600">Employee / Help</p>
        <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-bold text-gray-900 outline-none">
          Help
        </h1>
      </div>

      <div className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold text-gray-900">Quick answers</h2>
        {QUESTIONS.map(({ q, a }) => (
          <details key={q} className="group rounded-lg bg-tertiary px-4 py-3 outline-1 outline-gray-300">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-semibold text-gray-900">
              {q}
              <span aria-hidden="true" className="text-gray-500 transition-transform group-open:rotate-90">
                ›
              </span>
            </summary>
            <p className="mt-2 text-sm font-normal text-gray-700">{a}</p>
          </details>
        ))}
      </div>

      <form ref={formRef} onSubmit={submit} noValidate className="flex flex-col gap-4 rounded-xl bg-tertiary p-4 outline-1 outline-gray-300">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Tell an admin</h2>
          <p className="text-sm font-normal text-gray-600">Made a mistake or something isn&apos;t working? Admins can fix saved data.</p>
        </div>

        <fieldset aria-describedby={errors.category ? `${id}-category-error` : undefined}>
          <legend className="mb-2 text-sm font-semibold text-gray-800">What&apos;s the problem?</legend>
          <div className="flex flex-col gap-2">
            {EMPLOYEE_CATEGORIES.map((c) => (
              <label
                key={c.value}
                className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-sm font-medium has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-primary ${
                  form.category === c.value ? "border-primary bg-emerald-50 text-gray-900" : "border-gray-300 bg-white text-gray-800"
                }`}
              >
                <input
                  type="radio"
                  name={`${id}-category`}
                  value={c.value}
                  checked={form.category === c.value}
                  onChange={() => set("category", c.value)}
                  className="size-4 accent-primary"
                />
                {c.label}
              </label>
            ))}
          </div>
          <div id={`${id}-category-error`}>
            <ErrorText>{errors.category}</ErrorText>
          </div>
        </fieldset>

        <div>
          <label htmlFor={`${id}-item`} className="mb-1 block text-sm font-semibold text-gray-800">
            Which item? (optional)
          </label>
          <select id={`${id}-item`} className={field} value={form.itemId} onChange={(e) => set("itemId", e.target.value)}>
            <option value="">Not about a specific item</option>
            {recent.map((s) => (
              <option key={s.itemId} value={s.itemId}>
                {s.itemType} {shortItemId(s.itemId)} · {shortWhen(s.at)}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs font-normal text-gray-500">Items from your most recent submitted batches.</p>
        </div>

        <div>
          <label htmlFor={`${id}-message`} className="mb-1 block text-sm font-semibold text-gray-800">
            What happened?
          </label>
          <textarea
            id={`${id}-message`}
            rows={4}
            maxLength={MAX_MESSAGE}
            value={form.message}
            onChange={(e) => set("message", e.target.value)}
            placeholder="e.g. I scanned bin 1001 but meant 1010."
            aria-invalid={Boolean(errors.message)}
            aria-describedby={errors.message ? `${id}-message-error` : undefined}
            className={field}
          />
          <div id={`${id}-message-error`}>
            <ErrorText>{errors.message}</ErrorText>
          </div>
        </div>

        <ErrorText>{errors.form}</ErrorText>
        {notice && (
          <p role="status" className="text-sm font-semibold text-emerald-800">
            {notice}
          </p>
        )}
        {!online && <p className="text-sm font-normal text-gray-600">You&apos;re offline. You can send this once you have signal.</p>}
        <button
          type="submit"
          disabled={sending || !online}
          className="min-h-12 rounded-[10px] bg-primary px-4 font-semibold text-tertiary disabled:opacity-60"
        >
          {sending ? "Sending…" : "Send to admin"}
        </button>
      </form>

      <div className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold text-gray-900">Your requests</h2>
        <ErrorText>{loadError}</ErrorText>
        {requests === null && !loadError && (
          <p className="text-sm font-normal text-gray-600">{online ? "Loading…" : "Connect to see your requests."}</p>
        )}
        {requests?.length === 0 && <p className="text-sm font-normal text-gray-600">You haven&apos;t sent any yet.</p>}
        {requests && requests.length > 0 && (
          <ul className="flex flex-col gap-2">
            {requests.map((r) => (
              <li key={r.id} className="rounded-lg bg-tertiary px-4 py-3 outline-1 outline-gray-300">
                <div className="flex items-start justify-between gap-3">
                  <p className="font-semibold text-gray-900">{categoryLabel("employee", r.category)}</p>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      r.status === "resolved" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-900"
                    }`}
                  >
                    {r.status === "resolved" ? "Resolved" : "Waiting"}
                  </span>
                </div>
                <p className="mt-1 line-clamp-2 text-sm font-normal text-gray-700">{r.message}</p>
                <p className="mt-1 text-xs font-normal text-gray-500">Sent {shortWhen(r.createdAt)}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
