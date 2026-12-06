"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Button, ErrorText, Input, Label, Muted } from "@/components/ui";
import { CUSTOMER_CATEGORIES, MAX_MESSAGE, validateCustomerReport } from "@/lib/reports";

// On an item's consumer page: lets people report a problem. Sent to /api/reports;
// admins see it in the dashboard under Reports. No account needed.

type Props = {
  itemId: string;
  company: string;
  subject?: "product" | "shipment";
  fetcher?: typeof fetch;
};
type Field = "category" | "message" | "contact" | "form";
const empty = { category: "", message: "", contact: "", leave_blank: "" };

export default function ReportProblem({ itemId, company, subject = "product", fetcher }: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(empty);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [submittedContact, setSubmittedContact] = useState(false);
  // Closing the form or sending removes the focused control, so move focus somewhere sensible.
  // Set just before the change; the effect after that render moves focus once, then clears it.
  const focusTo = useRef<"opener" | "status" | "form" | null>(null);
  const setFocusTo = (target: "opener" | "status" | "form") => (focusTo.current = target);
  const openerRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const sendingRef = useRef(false);

  useEffect(() => {
    const target = focusTo.current;
    if (!target) return;
    focusTo.current = null;
    if (target === "opener") openerRef.current?.querySelector("button")?.focus();
    if (target === "status") statusRef.current?.focus();
    if (target === "form") formRef.current?.querySelector<HTMLInputElement>("input[type=radio]")?.focus();
  }, [sent, open]);

  const set = (key: keyof typeof empty, value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined, form: undefined }));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (sendingRef.current) return;
    const problems = validateCustomerReport(form);
    if (Object.keys(problems).length) {
      setErrors(problems);
      // Start at the first thing to fix, so the errors aren't all read out at once.
      const first = problems.category ? "input[type=radio]" : problems.message ? "textarea" : "input[type=email]";
      formRef.current?.querySelector<HTMLElement>(first)?.focus();
      return;
    }
    sendingRef.current = true;
    setErrors({}); // a retry that works shouldn't still show the last failure
    setSending(true);
    try {
      const res = await (fetcher ?? fetch)("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemId, ...form }),
      });
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) throw new Error(body.message || "We couldn't send your report. Please try again.");
      setSubmittedContact(form.contact.trim() !== "");
      setSent(true);
      setForm(empty);
      setFocusTo("status");
    } catch (err) {
      const offline = err instanceof TypeError;
      setErrors({
        form: offline ? "You seem to be offline. Please try again when you have signal." : (err as Error).message,
      });
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  return (
    <section className="px-6 pb-2" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="text-2xl font-bold">
        {sent ? "Thanks for letting us know" : `Something wrong with this ${subject}?`}
      </h2>
      <Muted className="mb-4">
        {sent
          ? `${company} has your report and will look into it.`
          : subject === "shipment"
            ? `Tell ${company} if a stop, delivery, or item on this shipment looks wrong.`
            : `Tell ${company} if it was damaged, tasted off, or the label was wrong.`}
      </Muted>
      <div className="rounded-xl border border-zinc-200 bg-white p-4">
        {sent && (
          <div role="status" ref={statusRef} tabIndex={-1} className="outline-none">
            <p className="text-zinc-700">
              {submittedContact ? "We'll reply by email if we need more details." : "No reply is needed. Thanks for helping us keep things right."}
            </p>
            <button
              type="button"
              className="mt-3 text-sm font-semibold text-green-800 underline"
              onClick={() => {
                setSent(false);
                setFocusTo("form");
              }}
            >
              Report something else
            </button>
          </div>
        )}

        {!sent && !open && (
          <div ref={openerRef}>
            <Button
              variant="secondary"
              className="w-full"
              onClick={() => {
                setOpen(true);
                setFocusTo("form");
              }}
            >
              Report a problem
            </Button>
          </div>
        )}

        {!sent && open && (
          <form ref={formRef} onSubmit={submit} noValidate className="flex flex-col gap-4">
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-zinc-800">What went wrong?</legend>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-describedby={errors.category ? `${id}-category-error` : undefined}>
                {CUSTOMER_CATEGORIES.map((c) => {
                  const checked = form.category === c.value;
                  return (
                    <label
                      key={c.value}
                      className={`cursor-pointer rounded-full border px-3.5 py-2 text-sm font-medium transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-green-800 ${
                        checked ? "border-green-800 bg-green-800 text-white" : "border-zinc-300 bg-white text-zinc-800 hover:border-green-800"
                      }`}
                    >
                      <input
                        type="radio"
                        name={`${id}-category`}
                        value={c.value}
                        checked={checked}
                        onChange={() => set("category", c.value)}
                        className="sr-only"
                      />
                      {c.label}
                    </label>
                  );
                })}
              </div>
              <div id={`${id}-category-error`}>
                <ErrorText>{errors.category}</ErrorText>
              </div>
            </fieldset>

            <div>
              <Label htmlFor={`${id}-message`}>What happened?</Label>
              <textarea
                id={`${id}-message`}
                rows={4}
                maxLength={MAX_MESSAGE}
                value={form.message}
                onChange={(e) => set("message", e.target.value)}
                placeholder={subject === "shipment"
                  ? "e.g. One of the listed items was missing at delivery."
                  : "e.g. Several arils were brown and soft when I opened the box."}
                aria-invalid={Boolean(errors.message)}
                aria-describedby={errors.message ? `${id}-message-error` : undefined}
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-base text-zinc-900"
              />
              <div className="flex items-start justify-between gap-3">
                <div id={`${id}-message-error`}>
                  <ErrorText>{errors.message}</ErrorText>
                </div>
                <span className="ml-auto mt-1 text-xs text-zinc-500">
                  {form.message.length}/{MAX_MESSAGE}
                </span>
              </div>
            </div>

            <div>
              <Label htmlFor={`${id}-contact`}>Email (optional)</Label>
              <Input
                id={`${id}-contact`}
                type="email"
                autoComplete="email"
                value={form.contact}
                onChange={(e) => set("contact", e.target.value)}
                aria-invalid={Boolean(errors.contact)}
                aria-describedby={`${id}-contact-hint${errors.contact ? ` ${id}-contact-error` : ""}`}
              />
              <p id={`${id}-contact-hint`} className="mt-1 text-xs text-zinc-500">
                Only if you&apos;d like {company} to reply. It isn&apos;t shown to anyone else.
              </p>
              <div id={`${id}-contact-error`}>
                <ErrorText>{errors.contact}</ErrorText>
              </div>
            </div>

            {/* Hidden from people; bots fill it in, and the server then ignores the report. Its name and
                label match nothing browsers or password managers autofill, so real reports aren't lost. */}
            <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
              <label htmlFor={`${id}-leave-blank`}>Leave this empty</label>
              <input
                id={`${id}-leave-blank`}
                name="leave_blank"
                tabIndex={-1}
                autoComplete="off"
                data-1p-ignore
                data-lpignore="true"
                value={form.leave_blank}
                onChange={(e) => set("leave_blank", e.target.value)}
              />
            </div>

            <ErrorText>{errors.form}</ErrorText>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={sending}>
                {sending ? "Sending…" : "Send report"}
              </Button>
              <Button
                variant="secondary"
                disabled={sending}
                onClick={() => {
                  setOpen(false);
                  setErrors({});
                  setFocusTo("opener");
                }}
              >
                Cancel
              </Button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
