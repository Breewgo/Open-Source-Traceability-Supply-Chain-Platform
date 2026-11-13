import type { SupabaseClient } from "@supabase/supabase-js";
import type { InviteInput } from "./invites";
import type { Role } from "./session";

export type TeamMember = {
  id: string;
  fullName: string;
  email: string | null;
  role: Role;
  createdAt: string;
  pending: boolean; // invited but hasn't signed in yet
};

type Row = { id: string; full_name: string | null; email: string | null; role: Role; created_at: string; pending: boolean };

// The admin's team, with emails and invite status (team_members() in schema.sql;
// admins only, so employees never see coworkers' emails).
export async function fetchTeam(client: Pick<SupabaseClient, "rpc">): Promise<TeamMember[]> {
  const { data, error } = await client.rpc("team_members");
  if (error) throw new Error(error.message);
  return ((data ?? []) as Row[]).map((p) => ({
    id: p.id,
    fullName: p.full_name || "Unnamed",
    email: p.email,
    role: p.role,
    createdAt: p.created_at,
    pending: p.pending,
  }));
}

export class InviteError extends Error {
  constructor(
    message: string,
    readonly field?: keyof InviteInput
  ) {
    super(message);
  }
}

// Calls our invite routes with the session token, so the server knows who's asking.
async function callInvites(
  client: Pick<SupabaseClient, "auth">,
  path: string,
  init: RequestInit,
  fetcher: typeof fetch
): Promise<string> {
  const { data } = await client.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new InviteError("Sign in again to manage invites.");
  let res: Response;
  try {
    res = await fetcher(path, { ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` } });
  } catch {
    throw new InviteError("Couldn't reach the server. Check your connection and try again.");
  }
  const body = (await res.json().catch(() => ({}))) as { message?: string; field?: keyof InviteInput };
  if (!res.ok) throw new InviteError(body.message || "That didn't work. Try again.", body.field);
  return body.message || "Done.";
}

// Sends an invite, or sends it again if they haven't accepted yet.
export const sendInvite = (client: Pick<SupabaseClient, "auth">, input: InviteInput, fetcher: typeof fetch = fetch) =>
  callInvites(client, "/api/invites", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) }, fetcher);

export const cancelInvite = (client: Pick<SupabaseClient, "auth">, userId: string, fetcher: typeof fetch = fetch) =>
  callInvites(client, `/api/invites/${encodeURIComponent(userId)}`, { method: "DELETE" }, fetcher);

// Removes someone who has accepted their invite (they keep their scan history).
export const removeMember = (client: Pick<SupabaseClient, "auth">, userId: string, fetcher: typeof fetch = fetch) =>
  callInvites(client, `/api/team/${encodeURIComponent(userId)}`, { method: "DELETE" }, fetcher);
