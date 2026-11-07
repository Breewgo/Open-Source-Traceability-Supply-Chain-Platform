"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Button, Card, ErrorText, Input, Label, Muted, Screen } from "@/components/ui";
import { validateInvite, type InviteInput } from "@/lib/invites";
import type { Role } from "@/lib/session";
import { InviteError, cancelInvite, fetchTeam, removeMember, sendInvite, type TeamMember } from "@/lib/team";

type Props = { client: SupabaseClient; currentUserId: string; onBack?: () => void };

const emptyForm = { fullName: "", email: "", role: "employee" as Role };
const select = "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-base text-zinc-900";

// Admin: the company's people, and a form to invite someone new (#5). The invited
// person gets an email from Supabase and sets their own password from the link.
export default function TeamScreen({ client, currentUserId, onBack }: Props) {
  const [team, setTeam] = useState<TeamMember[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState<Partial<Record<keyof InviteInput | "form", string>>>({});
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null); // member id with a Resend/Cancel/Remove in progress
  const [confirming, setConfirming] = useState<string | null>(null);
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setTeam(await fetchTeam(client));
      setLoadError("");
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, [client]);

  useEffect(() => {
    const first = setTimeout(load, 0);
    return () => clearTimeout(first);
  }, [load]);

  const set = (key: keyof typeof emptyForm, value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined, form: undefined }));
  };

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice("");
    const { errors: found } = validateInvite(form);
    if (Object.keys(found).length) return setErrors(found);
    setSending(true);
    try {
      const message = await sendInvite(client, form);
      setNotice(`${message} They'll get an email with a link to set their password.`);
      setForm(emptyForm);
      setErrors({});
      await load();
    } catch (e) {
      const field = e instanceof InviteError ? e.field : undefined;
      setErrors({ [field ?? "form"]: e instanceof Error ? e.message : String(e) });
      // They may have been added even though the email failed (they'd show as Pending).
      await load();
    } finally {
      setSending(false);
    }
  }

  async function act(member: TeamMember, action: "resend" | "cancel" | "remove") {
    setBusy(member.id);
    setRowError(null);
    setNotice("");
    try {
      const message =
        action === "resend"
          ? await sendInvite(client, { fullName: member.fullName, email: member.email ?? "", role: member.role })
          : action === "cancel"
            ? await cancelInvite(client, member.id)
            : await removeMember(client, member.id);
      setNotice(message);
      setConfirming(null);
      await load();
    } catch (e) {
      setRowError({ id: member.id, message: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <Screen title="Team" back={onBack && { label: "Management", onClick: onBack }}>
      <Card>
        <h2 className="mb-1 text-lg font-semibold">Invite someone</h2>
        <Muted className="mb-3">They&apos;ll get an email with a link to set their password. Nobody can sign up on their own.</Muted>
        <form onSubmit={invite} noValidate className="flex flex-col gap-3">
          <div>
            <Label htmlFor="invite-name">Name</Label>
            <Input id="invite-name" autoComplete="off" value={form.fullName} onChange={(e) => set("fullName", e.target.value)} />
            <ErrorText>{errors.fullName}</ErrorText>
          </div>
          <div>
            <Label htmlFor="invite-email">Email</Label>
            <Input
              id="invite-email"
              type="email"
              autoComplete="off"
              placeholder="name@gmail.com or name@outlook.com"
              value={form.email}
              onChange={(e) => set("email", e.target.value)}
            />
            <ErrorText>{errors.email}</ErrorText>
          </div>
          <div>
            <Label htmlFor="invite-role">Role</Label>
            <select id="invite-role" className={select} value={form.role} onChange={(e) => set("role", e.target.value)}>
              <option value="employee">Employee (scans and registers items)</option>
              <option value="admin">Admin (also manages items, item types and the team)</option>
            </select>
            <ErrorText>{errors.role}</ErrorText>
          </div>
          <ErrorText>{errors.form}</ErrorText>
          {notice && (
            <p role="status" className="text-sm text-green-800">
              {notice}
            </p>
          )}
          <Button type="submit" disabled={sending}>
            {sending ? "Sending…" : "Send invite"}
          </Button>
        </form>
      </Card>

      <h2 className="mb-2 mt-5 text-lg font-semibold">People</h2>
      <ErrorText>{loadError}</ErrorText>
      {!team && !loadError && <Muted>Loading…</Muted>}
      <ul aria-label="Team members">
        {team?.map((m) => {
          const isMe = m.id === currentUserId;
          const canManage = m.pending && !isMe && Boolean(m.email);
          const canRemove = !m.pending && !isMe;
          return (
            <li key={m.id}>
              <Card>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold">
                      {m.fullName}
                      {isMe && <span className="font-normal text-zinc-500"> (you)</span>}
                    </p>
                    {m.email && <Muted className="truncate">{m.email}</Muted>}
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    {m.pending && (
                      <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900">Pending</span>
                    )}
                    <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-semibold">
                      {m.role === "admin" ? "Admin" : "Employee"}
                    </span>
                  </div>
                </div>
                {canManage && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Muted className="mr-auto">Hasn&apos;t accepted the invite yet.</Muted>
                    <Button variant="secondary" disabled={busy === m.id} onClick={() => act(m, "resend")} aria-label={`Resend invite to ${m.fullName}`}>
                      {busy === m.id && confirming !== m.id ? "Sending…" : "Resend"}
                    </Button>
                    <Button
                      variant="secondary"
                      className="text-red-700"
                      disabled={busy === m.id}
                      onClick={() => setConfirming(m.id)}
                      aria-label={`Cancel invite to ${m.fullName}`}
                    >
                      Cancel invite
                    </Button>
                  </div>
                )}
                {canRemove && confirming !== m.id && (
                  <div className="mt-3 flex justify-end">
                    <Button
                      variant="secondary"
                      className="text-red-700"
                      disabled={busy === m.id}
                      onClick={() => {
                        setRowError(null);
                        setConfirming(m.id);
                      }}
                      aria-label={`Remove ${m.fullName}`}
                    >
                      Remove
                    </Button>
                  </div>
                )}
                {canRemove && confirming === m.id && (
                  <div role="alertdialog" aria-label={`Remove ${m.fullName}?`} className="mt-3 rounded-lg border border-red-300 bg-red-50 p-3">
                    <p className="text-sm text-red-900">
                      Remove {m.fullName} from the team? They won&apos;t be able to sign in anymore. Their past scans stay in the
                      history, and you can bring them back by inviting their email again.
                    </p>
                    <div className="mt-2 flex gap-2">
                      <Button className="bg-red-700 hover:bg-red-800" disabled={busy === m.id} onClick={() => act(m, "remove")}>
                        {busy === m.id ? "Removing…" : `Yes, remove ${m.fullName.split(" ")[0]}`}
                      </Button>
                      <Button variant="secondary" disabled={busy === m.id} onClick={() => setConfirming(null)}>
                        Keep them
                      </Button>
                    </div>
                  </div>
                )}
                {canManage && confirming === m.id && (
                  <div role="alertdialog" aria-label={`Cancel invite to ${m.fullName}?`} className="mt-3 rounded-lg border border-red-300 bg-red-50 p-3">
                    <p className="text-sm text-red-900">
                      Cancel {m.fullName}&apos;s invite? The link in their email will stop working.
                    </p>
                    <div className="mt-2 flex gap-2">
                      <Button className="bg-red-700 hover:bg-red-800" disabled={busy === m.id} onClick={() => act(m, "cancel")}>
                        {busy === m.id ? "Cancelling…" : "Yes, cancel invite"}
                      </Button>
                      <Button variant="secondary" disabled={busy === m.id} onClick={() => setConfirming(null)}>
                        Keep it
                      </Button>
                    </div>
                  </div>
                )}
                {rowError?.id === m.id && <ErrorText>{rowError.message}</ErrorText>}
              </Card>
            </li>
          );
        })}
      </ul>
    </Screen>
  );
}
