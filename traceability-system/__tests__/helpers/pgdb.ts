// Runs our real supabase/schema.sql and seed.sql in an in-process Postgres
// (PGlite, Postgres compiled to WebAssembly), so database rules are tested in CI
// without Docker or a Supabase project. A small shim stands in for the parts
// Supabase provides: the auth schema, auth.uid(), the anon/authenticated roles,
// their default grants, and the realtime publication.
import fs from "fs";
import path from "path";
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const root = path.join(__dirname, "..", "..");
const read = (f: string) => fs.readFileSync(path.join(root, f), "utf8");

export const COMPANY_ID = "00000000-0000-0000-0000-000000000001";
export const ADMIN_ID = "aaaaaaaa-0000-4000-8000-000000000001";
export const EMPLOYEE_ID = "aaaaaaaa-0000-4000-8000-000000000002";
export const TEST_BIN_ID = "00000000-0000-0000-0000-0000000b1001";

const SUPABASE_SHIM = `
  set time zone 'UTC';
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key, email text unique, email_confirmed_at timestamptz, last_sign_in_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  create publication supabase_realtime;
`;

export async function createDb(): Promise<PGlite> {
  const db = await PGlite.create({ extensions: { pgcrypto } });
  await db.exec(SUPABASE_SHIM);
  await db.exec(read("supabase/schema.sql"));
  // Both test accounts have signed in before (so they aren't "pending" invites).
  await db.query("insert into auth.users (id, email, email_confirmed_at, last_sign_in_at) values ($1, 'admin@test.com', now(), now()), ($2, 'employee@test.com', now(), now())", [
    ADMIN_ID,
    EMPLOYEE_ID,
  ]);
  await db.exec(read("supabase/seed.sql"));
  return db;
}

// Run fn with a PostgREST-like session: role anon, or authenticated as userId.
export async function as<T>(db: PGlite, userId: string | null, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [userId || ""]);
    await tx.exec(`set local role ${userId ? "authenticated" : "anon"}`);
    return fn(tx);
  });
}

// Run fn as Supabase's server-side service role (what API routes use with the secret key).
export async function asService<T>(db: PGlite, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claim.sub', '', true)");
    await tx.exec("set local role service_role");
    return fn(tx);
  });
}
