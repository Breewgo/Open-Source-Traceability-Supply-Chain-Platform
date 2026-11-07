// A stand-in for supabase.auth (server side, service key) that behaves like Supabase
// Auth where it matters for invites:
//  - createUser refuses any address that already has an account (422 email_exists);
//  - inviting a new address creates an account and "sends" an email;
//  - inviting an address whose account was never confirmed re-sends to that account
//    (no error), while a confirmed one gets 422 email_exists;
//  - updateUserById({ ban_duration }) blocks ("876000h") or unblocks ("none") an account;
//  - deleting an account deletes its profile (profiles.id references auth.users on delete cascade).
import type { PGlite } from "@electric-sql/pglite";

type Account = { id: string; email: string; created_at: string; last_sign_in_at: string | null };

export function fakeAuthAdmin(db: PGlite, tokens: Record<string, string>) {
  const accounts = new Map<string, Account>();
  const sent: { email: string; redirectTo?: string }[] = [];
  const deleted: string[] = [];
  let nextError: { message: string; status?: number; code?: string } | null = null;
  const created: string[] = [];
  const banned = new Set<string>();
  let nextUpdateError: { message: string } | null = null;

  const auth = {
    getUser: async (token: string) =>
      tokens[token] ? { data: { user: { id: tokens[token] } }, error: null } : { data: { user: null }, error: { message: "invalid JWT" } },
    admin: {
      createUser: async ({ email }: { email: string }) => {
        const account = { id: crypto.randomUUID(), email, created_at: new Date().toISOString(), last_sign_in_at: null };
        const { rows } = await db.query("insert into auth.users (id, email) values ($1, $2) on conflict (email) do nothing returning id", [account.id, email]);
        if (!rows.length) return { data: { user: null }, error: { message: "A user with this email address has already been registered", status: 422, code: "email_exists" } };
        accounts.set(account.id, account);
        created.push(account.id);
        return { data: { user: { ...account } }, error: null };
      },
      inviteUserByEmail: async (email: string, options: { redirectTo?: string } = {}) => {
        if (nextError) {
          const error = nextError;
          nextError = null;
          return { data: { user: null }, error };
        }
        let account = [...accounts.values()].find((a) => a.email === email);
        if (!account) {
          const { rows } = await db.query<{ id: string; last_sign_in_at: string | null }>("select id, last_sign_in_at from auth.users where email = $1", [email]);
          if (rows[0]) account = { id: rows[0].id, email, created_at: new Date().toISOString(), last_sign_in_at: rows[0].last_sign_in_at };
        }
        if (account?.last_sign_in_at)
          return { data: { user: null }, error: { message: "A user with this email address has already been registered", status: 422, code: "email_exists" } };
        if (!account) {
          account = { id: crypto.randomUUID(), email, created_at: new Date().toISOString(), last_sign_in_at: null };
          accounts.set(account.id, account);
          await db.query("insert into auth.users (id, email) values ($1, $2)", [account.id, email]);
        }
        sent.push({ email, redirectTo: options.redirectTo });
        return { data: { user: { ...account } }, error: null };
      },
      updateUserById: async (id: string, attrs: { ban_duration?: string }) => {
        if (nextUpdateError) {
          const error = nextUpdateError;
          nextUpdateError = null;
          return { data: { user: null }, error };
        }
        if (attrs.ban_duration === "none") banned.delete(id);
        else if (attrs.ban_duration) banned.add(id);
        return { data: { user: { id } }, error: null };
      },
      getUserById: async (id: string) => {
        const account = accounts.get(id);
        if (account) return { data: { user: { ...account } }, error: null };
        const { rows } = await db.query<{ id: string; email: string; last_sign_in_at: string | null }>(
          "select id, email, last_sign_in_at from auth.users where id = $1",
          [id]
        );
        return rows[0] ? { data: { user: rows[0] }, error: null } : { data: { user: null }, error: { message: "User not found", status: 404 } };
      },
      deleteUser: async (id: string) => {
        deleted.push(id);
        accounts.delete(id);
        await db.query("delete from auth.users where id = $1", [id]);
        return { data: {}, error: null };
      },
    },
  };

  return {
    auth,
    sent,
    deleted,
    created,
    banned,
    failNextUpdate: (error: { message: string }) => (nextUpdateError = error),
    failNextInvite: (error: { message: string; status?: number; code?: string }) => (nextError = error),
    // The person opened the link and signed in.
    accept: async (email: string) => {
      const account = [...accounts.values()].find((a) => a.email === email)!;
      account.last_sign_in_at = new Date().toISOString();
      await db.query("update auth.users set last_sign_in_at = now() where id = $1", [account.id]);
    },
  };
}
