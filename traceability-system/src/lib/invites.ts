import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { Role } from "./session";

// Admin invites an employee (#5, #32, #33): Supabase emails them a link to set their
// own password, and their profile is created in the admin's company. Runs on the
// server with the service key (see src/app/api/invites/).

export type InviteInput = { fullName: string; email: string; role: Role };
export type InviteResult = { status: number; body: { message: string; userId?: string; field?: keyof InviteInput } };
type Admin = Pick<SupabaseClient, "auth" | "from">;
type AuthError = { message: string; status?: number; code?: string } | null;
type Existing = { id: string; company_id: string; removed_at: string | null };

// Supabase has no "ban forever"; 100 years is how its docs suggest doing it.
const BAN_FOREVER = "876000h";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateInvite(input: unknown) {
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const fullName = typeof raw.fullName === "string" ? raw.fullName.trim() : "";
  const email = typeof raw.email === "string" ? raw.email.trim().toLowerCase() : "";
  const role = raw.role;
  const errors: Partial<Record<keyof InviteInput, string>> = {};
  if (!fullName) errors.fullName = "Enter their name.";
  else if (fullName.length > 80) errors.fullName = "Keep the name under 80 characters.";
  if (!email) errors.email = "Enter their email.";
  else if (!EMAIL.test(email) || email.length > 254) errors.email = "That doesn't look like an email address.";
  if (role !== "admin" && role !== "employee") errors.role = "Choose a role.";
  return { errors, value: { fullName, email, role: role as Role } };
}

const fail = (status: number, message: string, field?: keyof InviteInput): InviteResult => ({ status, body: { message, field } });
const ok = (status: number, message: string, userId?: string): InviteResult => ({ status, body: { message, userId } });
const hasSignedIn = (user: Pick<User, "last_sign_in_at"> | null | undefined) => Boolean(user?.last_sign_in_at);

// Only a signed-in admin may manage invites, and only in their own company. An admin
// who was removed keeps the admin role on their (removed) profile, and their access
// token can stay valid for up to an hour, so check removed_at too: these routes use
// the service key, which skips the database's own checks.
async function requireAdmin(admin: Admin, accessToken: string | null) {
  if (!accessToken) return fail(401, "Sign in again to manage invites.");
  const caller = await admin.auth.getUser(accessToken);
  if (caller.error || !caller.data.user) return fail(401, "Sign in again to manage invites.");
  const me = await admin.from("profiles").select("company_id, role, removed_at").eq("id", caller.data.user.id).maybeSingle();
  if (me.error) return fail(500, me.error.message);
  if (!me.data || me.data.removed_at || me.data.role !== "admin") return fail(403, "Only admins can manage invites.");
  return { id: caller.data.user.id, companyId: me.data.company_id as string };
}

export async function inviteEmployee({
  admin,
  accessToken,
  input,
  redirectTo,
}: {
  admin: Admin;
  accessToken: string | null;
  input: unknown;
  redirectTo: string;
}): Promise<InviteResult> {
  const me = await requireAdmin(admin, accessToken);
  if ("status" in me) return me;

  const { errors, value } = validateInvite(input);
  const first = (Object.keys(errors) as (keyof InviteInput)[])[0];
  if (first) return fail(400, errors[first]!, first);
  const { email, fullName, role } = value;
  const options = { redirectTo, data: { full_name: fullName } };

  // Already invited? (profiles.email is always stored lowercase: here, by the schema's
  // backfill and by seed.sql.)
  const existing = await admin.from("profiles").select("id, company_id, removed_at").eq("email", email).maybeSingle();
  if (existing.error) return fail(500, existing.error.message);
  if (existing.data) return resendOrRefuse(admin, me.companyId, existing.data, email, options, { fullName, role });

  // Create the account ourselves first. Supabase refuses if the address already has
  // one (confirmed or not), so success means this request made it, and it's the only
  // account this code will ever delete.
  const created = await admin.auth.admin.createUser({ email, email_confirm: false, user_metadata: { full_name: fullName } });
  if (created.error || !created.data.user) {
    const [status, message, field] = inviteError(created.error, email);
    if (status === 409) {
      // Another admin may have invited them a moment ago: if they're now on a team,
      // treat it like any repeat invite. Otherwise the account was made outside the
      // app; leave it alone.
      const now = await admin.from("profiles").select("id, company_id, removed_at").eq("email", email).maybeSingle();
      if (now.data) return resendOrRefuse(admin, me.companyId, now.data, email, options, { fullName, role });
    }
    return fail(status, message, field);
  }
  const userId = created.data.user.id;

  const profile = await admin
    .from("profiles")
    .insert({ id: userId, company_id: me.companyId, full_name: fullName, role, email });
  if (profile.error) {
    const removed = await admin.auth.admin.deleteUser(userId);
    if (removed.error) {
      return fail(500, `The invite couldn't be finished. Remove ${email} under Supabase → Authentication → Users, then try again.`);
    }
    return fail(500, "The invite couldn't be finished. Nothing was sent; try again.");
  }

  // Now email them. For an unconfirmed account Supabase sends the invite link.
  const invited = await admin.auth.admin.inviteUserByEmail(email, options);
  if (invited.error) {
    // They're on the team (Pending) but didn't get the email; Resend will retry.
    const [status, message] = inviteError(invited.error, email);
    return { status: status === 429 ? 429 : 502, body: { message: `${fullName} was added, but the email didn't send: ${message} Press Resend once that's fixed.`, userId } };
  }
  return ok(201, `Invite sent to ${email}.`, userId);
}

async function resendOrRefuse(
  admin: Admin,
  companyId: string,
  existing: Existing,
  email: string,
  options: { redirectTo: string; data: { full_name: string } },
  person: { fullName: string; role: Role }
): Promise<InviteResult> {
  // Don't say which company: just that the address is taken.
  if (existing.company_id !== companyId) return fail(409, `${email} already has an account.`, "email");
  const account = await admin.auth.admin.getUserById(existing.id);
  if (account.error) return fail(500, account.error.message);
  if (existing.removed_at) return reinstate(admin, existing.id, email, options, person, hasSignedIn(account.data.user));
  if (hasSignedIn(account.data.user)) return fail(409, `${email} is already on your team.`, "email");
  // Still pending: keep any corrected name or role from the form, then send the
  // invite again (same account, new link).
  const corrected = await admin.from("profiles").update({ full_name: person.fullName, role: person.role }).eq("id", existing.id);
  if (corrected.error) return fail(500, corrected.error.message);
  const resent = await admin.auth.admin.inviteUserByEmail(email, options);
  if (resent.error) return fail(...inviteError(resent.error, email));
  return ok(200, `Invite sent to ${email} again.`, existing.id);
}

// Inviting someone who was removed puts them back, with the name and role from the
// form. They keep their old password; if they never set one, they get a new invite.
async function reinstate(
  admin: Admin,
  userId: string,
  email: string,
  options: { redirectTo: string; data: { full_name: string } },
  person: { fullName: string; role: Role },
  signedInBefore: boolean
): Promise<InviteResult> {
  const unbanned = await admin.auth.admin.updateUserById(userId, { ban_duration: "none" });
  if (unbanned.error) return fail(500, unbanned.error.message);
  const back = await admin
    .from("profiles")
    .update({ removed_at: null, full_name: person.fullName, role: person.role })
    .eq("id", userId);
  if (back.error) {
    // Put the block back so sign-in and the profile agree (still removed).
    const reblocked = await admin.auth.admin.updateUserById(userId, { ban_duration: BAN_FOREVER });
    if (reblocked.error) {
      return fail(500, `${email} couldn't be brought back, and their sign-in is unblocked. Try again, or remove them again from Users.`);
    }
    return fail(500, `${email} couldn't be brought back. Nothing changed; try again.`);
  }
  if (signedInBefore) return ok(200, `${person.fullName} is back on your team. They can sign in with their old password.`, userId);
  const resent = await admin.auth.admin.inviteUserByEmail(email, options);
  if (resent.error) return fail(...inviteError(resent.error, email));
  return ok(200, `${person.fullName} is back on your team. Invite sent to ${email} again.`, userId);
}

// Removes someone who has accepted their invite. Their account is blocked from
// signing in and their profile is marked removed (which cuts off all data access;
// see removed_at in schema.sql). Nothing is deleted, so their past scans keep
// showing who made them. Inviting them again brings them back.
export async function removeMember({
  admin,
  accessToken,
  userId,
}: {
  admin: Admin;
  accessToken: string | null;
  userId: string;
}): Promise<InviteResult> {
  const me = await requireAdmin(admin, accessToken);
  if ("status" in me) return me;
  if (userId === me.id) return fail(400, "You can't remove yourself. Ask another admin.");
  const target = await admin.from("profiles").select("id, company_id, full_name, removed_at").eq("id", userId).maybeSingle();
  if (target.error) return fail(500, target.error.message);
  if (!target.data || target.data.company_id !== me.companyId || target.data.removed_at) {
    return fail(404, "They aren't on your team anymore.");
  }
  const account = await admin.auth.admin.getUserById(userId);
  if (account.error) return fail(500, account.error.message);
  if (!hasSignedIn(account.data.user)) return fail(409, "They haven't accepted their invite yet. Use Cancel invite instead.");

  const banned = await admin.auth.admin.updateUserById(userId, { ban_duration: BAN_FOREVER });
  if (banned.error) return fail(500, banned.error.message);
  const removed = await admin.from("profiles").update({ removed_at: new Date().toISOString() }).eq("id", userId);
  if (removed.error) {
    await admin.auth.admin.updateUserById(userId, { ban_duration: "none" });
    return fail(500, removed.error.message);
  }
  return ok(200, `${target.data.full_name || "That person"} was removed from the team.`);
}

// Cancels an invite nobody has accepted yet: deletes the account (its profile goes with it).
export async function cancelInvite({
  admin,
  accessToken,
  userId,
}: {
  admin: Admin;
  accessToken: string | null;
  userId: string;
}): Promise<InviteResult> {
  const me = await requireAdmin(admin, accessToken);
  if ("status" in me) return me;
  if (userId === me.id) return fail(400, "You can't cancel your own account.");
  const target = await admin.from("profiles").select("id, company_id, email").eq("id", userId).maybeSingle();
  if (target.error) return fail(500, target.error.message);
  if (!target.data || target.data.company_id !== me.companyId) return fail(404, "That invite doesn't exist anymore.");
  const account = await admin.auth.admin.getUserById(userId);
  if (account.error) return fail(500, account.error.message);
  if (hasSignedIn(account.data.user)) return fail(409, "They've already accepted the invite, so it can't be cancelled.");
  const removed = await admin.auth.admin.deleteUser(userId);
  if (removed.error) return fail(500, removed.error.message);
  return ok(200, `Invite to ${target.data.email ?? "them"} cancelled.`);
}

export function inviteError(error: AuthError, email: string): [number, string, (keyof InviteInput)?] {
  const code = error?.code ?? "";
  const text = error?.message ?? "";
  if (code === "email_exists" || code === "user_already_exists" || /already (been )?registered/i.test(text))
    return [409, `${email} already has an account.`, "email"];
  if (code === "email_address_invalid" || code === "email_address_not_authorized")
    return [400, "Supabase won't send email to that address. Check it's spelled right.", "email"];
  if (error?.status === 429 || code === "over_email_send_rate_limit" || code === "over_request_rate_limit")
    return [429, "Too many emails were sent recently. Wait a bit and try again (see the email setup in the README)."];
  if (/error sending|smtp/i.test(text)) return [502, "The invite email couldn't be sent. Check the email (SMTP) settings in Supabase."];
  return [500, text || "The invite couldn't be sent."];
}
