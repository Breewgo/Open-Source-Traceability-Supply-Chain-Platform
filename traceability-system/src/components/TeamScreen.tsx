"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Button, ErrorText, Input, Label, Muted } from "@/components/ui";
import { validateInvite, type InviteInput } from "@/lib/invites";
import type { Role } from "@/lib/session";
import {
  InviteError,
  cancelInvite,
  fetchTeam,
  filterTeam,
  removeMember,
  sendInvite,
  type RoleFilter,
  type StatusFilter,
  type TeamMember,
} from "@/lib/team";

type Props = { client: SupabaseClient; currentUserId: string };

const emptyForm = { fullName: "", email: "", role: "employee" as Role };
const select = "w-full rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-normal text-gray-900";
const cell = "px-4 py-4 align-top";
const badge = "rounded-full px-2.5 py-1 text-xs font-semibold";

// Admin dashboard → Users: the company's people, and a form to invite someone new (#5).
// The invited person gets an email from Supabase and sets their own password from the link.
// The list can be searched and filtered by role and status, including removed people,
// who can be brought back (#10).
export default function TeamScreen({ client, currentUserId }: Props) {
  const [team, setTeam] = useState<TeamMember[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState<Partial<Record<keyof InviteInput | "form", string>>>({});
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<string | null>(null); // member id with a Resend/Cancel/Remove in progress
  const [confirming, setConfirming] = useState<string | null>(null);
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null);
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("current");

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

  async function act(member: TeamMember, action: "resend" | "cancel" | "remove" | "restore") {
    setBusy(member.id);
    setRowError(null);
    setNotice("");
    try {
      const message =
        // Inviting a removed person's email again brings them back (see inviteEmployee).
        action === "resend" || action === "restore"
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

  const shown = team ? filterTeam(team, query, roleFilter, statusFilter) : [];
  const current = team?.filter((m) => !m.removedAt) ?? [];
  const pendingCount = current.filter((m) => m.pending).length;
  const removedCount = (team?.length ?? 0) - current.length;

  return (
    <main className="flex min-w-0 flex-col gap-5 p-4 text-gray-900 md:p-6">
      <div>
        <h1 className="text-3xl font-bold">Users</h1>
        <Muted className="mt-1 font-normal">See who has access, invite new employees or admins, and remove access.</Muted>
      </div>

      <section aria-labelledby="invite-heading" className="rounded-xl border border-gray-200 bg-white p-4 md:p-6">
        <h2 id="invite-heading" className="text-lg font-semibold">
          Invite someone
        </h2>
        <Muted className="mb-4 font-normal">They&apos;ll get an email with a link to set their password. Nobody can sign up on their own.</Muted>
        <form onSubmit={invite} noValidate className="grid gap-3 md:grid-cols-3">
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
              <option value="employee">Employee</option>
              <option value="admin">Admin</option>
            </select>
            <p className="mt-1 text-xs text-gray-500">Employees scan and register items. Admins also manage objects and users.</p>
            <ErrorText>{errors.role}</ErrorText>
          </div>
          <div className="flex flex-wrap items-center gap-3 md:col-span-3">
            <Button type="submit" disabled={sending}>
              {sending ? "Sending…" : "Send invite"}
            </Button>
            {notice && (
              <p role="status" className="text-sm text-green-800">
                {notice}
              </p>
            )}
          </div>
          <div className="md:col-span-3">
            <ErrorText>{errors.form}</ErrorText>
          </div>
        </form>
      </section>

      <ErrorText>{loadError}</ErrorText>
      {!team && !loadError && <Muted>Loading…</Muted>}
      {team && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="w-full sm:w-80">
            <span className="sr-only">Search users</span>
            <Input
              type="search"
              placeholder="Search by name or email..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full rounded-lg border border-gray-300 bg-white px-4 py-2.5 text-sm font-normal"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold uppercase text-gray-500">
            Role
            <select aria-label="Filter by role" className={select} value={roleFilter} onChange={(e) => setRoleFilter(e.target.value as RoleFilter)}>
              <option value="all">All roles</option>
              <option value="admin">Admins</option>
              <option value="employee">Employees</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold uppercase text-gray-500">
            Status
            <select aria-label="Filter by status" className={select} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}>
              <option value="current">Active and pending</option>
              <option value="active">Active</option>
              <option value="pending">Pending invites</option>
              <option value="removed">Removed</option>
              <option value="all">Everyone</option>
            </select>
          </label>
        </div>
      )}
      {team && (
        <section aria-label="People" className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <div className="overflow-x-auto">
            <table aria-label="Team members" className="w-full min-w-[640px] text-left text-sm font-normal">
              <thead className="border-b border-gray-200 bg-gray-100 text-xs font-semibold uppercase text-gray-500">
                <tr>
                  <th scope="col" className={cell}>Name</th>
                  <th scope="col" className={cell}>Email</th>
                  <th scope="col" className={cell}>Role</th>
                  <th scope="col" className={`${cell} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {shown.map((m) => {
                  const isMe = m.id === currentUserId;
                  const removed = Boolean(m.removedAt);
                  const canManage = !removed && m.pending && !isMe && Boolean(m.email);
                  const canRemove = !removed && !m.pending && !isMe;
                  const canRestore = removed && Boolean(m.email);
                  const asking = confirming === m.id;
                  return (
                    <tr key={m.id} className={asking ? "bg-red-50/40" : removed ? "text-gray-500" : ""}>
                      <td className={`${cell} font-medium`}>
                        {m.fullName}
                        {isMe && <span className="font-normal text-gray-500"> (you)</span>}
                      </td>
                      <td className={`${cell} break-all text-gray-600`}>{m.email ?? "—"}</td>
                      <td className={cell}>
                        <span className="flex flex-wrap gap-1.5">
                          <span className={`${badge} bg-zinc-100`}>{m.role === "admin" ? "Admin" : "Employee"}</span>
                          {m.pending && !removed && <span className={`${badge} bg-amber-100 text-amber-900`}>Pending</span>}
                          {removed && <span className={`${badge} bg-red-100 text-red-800`}>Removed</span>}
                        </span>
                      </td>
                      <td className={`${cell} text-right`}>
                        {canManage && !asking && (
                          <span className="inline-flex flex-wrap justify-end gap-2">
                            <Button variant="secondary" disabled={busy === m.id} onClick={() => act(m, "resend")} aria-label={`Resend invite to ${m.fullName}`}>
                              {busy === m.id ? "Sending…" : "Resend"}
                            </Button>
                            <Button
                              variant="secondary"
                              className="text-red-700"
                              disabled={busy === m.id}
                              onClick={() => {
                                setRowError(null);
                                setConfirming(m.id);
                              }}
                              aria-label={`Cancel invite to ${m.fullName}`}
                            >
                              Cancel invite
                            </Button>
                          </span>
                        )}
                        {canRestore && (
                          <Button variant="secondary" disabled={busy === m.id} onClick={() => act(m, "restore")} aria-label={`Bring back ${m.fullName}`}>
                            {busy === m.id ? "Bringing back…" : "Bring back"}
                          </Button>
                        )}
                        {canRemove && !asking && (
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
                        )}
                        {asking && canRemove && (
                          <div role="alertdialog" aria-label={`Remove ${m.fullName}?`} className="ml-auto max-w-sm rounded-lg border border-red-300 bg-red-50 p-3 text-left">
                            <p className="text-sm text-red-900">
                              Remove {m.fullName} from the team? They won&apos;t be able to sign in anymore. Their past scans stay in the
                              history, and you can bring them back by inviting their email again.
                            </p>
                            <div className="mt-2 flex flex-wrap gap-2">
                              <Button className="bg-red-700 hover:bg-red-800" disabled={busy === m.id} onClick={() => act(m, "remove")}>
                                {busy === m.id ? "Removing…" : `Yes, remove ${m.fullName.split(" ")[0]}`}
                              </Button>
                              <Button variant="secondary" disabled={busy === m.id} onClick={() => setConfirming(null)}>
                                Keep them
                              </Button>
                            </div>
                          </div>
                        )}
                        {asking && canManage && (
                          <div role="alertdialog" aria-label={`Cancel invite to ${m.fullName}?`} className="ml-auto max-w-sm rounded-lg border border-red-300 bg-red-50 p-3 text-left">
                            <p className="text-sm text-red-900">Cancel {m.fullName}&apos;s invite? The link in their email will stop working.</p>
                            <div className="mt-2 flex flex-wrap gap-2">
                              <Button className="bg-red-700 hover:bg-red-800" disabled={busy === m.id} onClick={() => act(m, "cancel")}>
                                {busy === m.id ? "Cancelling…" : "Yes, cancel invite"}
                              </Button>
                              <Button variant="secondary" disabled={busy === m.id} onClick={() => setConfirming(null)}>
                                Keep it
                              </Button>
                            </div>
                          </div>
                        )}
                        {rowError?.id === m.id && (
                          <div className="text-left">
                            <ErrorText>{rowError.message}</ErrorText>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {shown.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-6 py-12 text-center text-gray-500">
                      {team.length === 0 ? "No one on the team yet." : "No one matches your search."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <footer className="border-t border-gray-200 px-6 py-4 text-sm font-normal text-gray-500">
            {current.length} {current.length === 1 ? "person" : "people"}
            {pendingCount > 0 && ` · ${pendingCount} pending`}
            {removedCount > 0 && ` · ${removedCount} removed`}
            {shown.length !== current.length && ` · showing ${shown.length}`}
          </footer>
        </section>
      )}
    </main>
  );
}
