import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

// Only a newly created, isolated Docker database is used. No connection URL or
// credentials are accepted, so these fixture writes cannot target Supabase.
export const ids = {
  company: "00000000-0000-0000-0000-000000000001",
  admin: "aaaaaaaa-0000-4000-8000-000000000001",
  employee: "aaaaaaaa-0000-4000-8000-000000000002",
  bin: "00000000-0000-0000-0000-0000000b1001",
  bin2: "bbbbbbbb-0000-4000-8000-000000000002",
  field: "ffffffff-0000-4000-8000-000000000001",
  truck: "cccccccc-0000-4000-8000-000000000001",
  truck2: "cccccccc-0000-4000-8000-000000000002",
  binType: "00000000-0000-0000-0000-0000000000b1",
  fieldType: "00000000-0000-0000-0000-0000000000f1",
  truckType: "00000000-0000-0000-0000-0000000000a1",
  otherCompany: "dddddddd-0000-4000-8000-000000000001",
  otherUser: "dddddddd-0000-4000-8000-000000000002",
  otherType: "dddddddd-0000-4000-8000-000000000003",
  otherChildType: "dddddddd-0000-4000-8000-000000000006",
  otherParent: "dddddddd-0000-4000-8000-000000000004",
  otherChild: "dddddddd-0000-4000-8000-000000000005",
};

export const quote = (value) => value === null ? "null" : `'${String(value).replaceAll("'", "''")}'`;
export const event = (parent = ids.truck, children = [ids.bin], details = {}) => ({
  link_id: randomUUID(), parent_item_id: parent, child_item_ids: children,
  details, location_id: null, linked_at: "2026-11-01T18:15:00Z",
});
export const saveSql = (draft) => `select public.create_link(
  ${quote(draft.link_id)}, ${quote(draft.parent_item_id)}, ${quote(JSON.stringify(draft.child_item_ids))}::jsonb,
  ${quote(draft.location_id)}, ${quote(JSON.stringify(draft.details))}::jsonb, ${quote(draft.linked_at)});`;

function processResult(child) {
  const result = { code: null, stdout: "", stderr: "", exited: false };
  child.stdout.on("data", (data) => { result.stdout += data; });
  child.stderr.on("data", (data) => { result.stderr += data; });
  const done = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) => { result.code = code; result.exited = true; resolve(result); });
  });
  return { child, result, done };
}

async function docker(args) {
  const job = processResult(spawn("docker", args, { stdio: ["ignore", "pipe", "pipe"] }));
  return job.done;
}

function success(result) {
  assert.equal(result.code, 0, result.stderr);
  return result.stdout.trim();
}

export async function until(check, description) {
  const deadline = Date.now() + 15_000;
  while (!await check()) {
    assert.ok(Date.now() < deadline, `Timed out waiting for ${description}`);
    await delay(50);
  }
}

const shim = `
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text unique, email_confirmed_at timestamptz, last_sign_in_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
  $$;
  grant usage on schema public, auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  create publication supabase_realtime;
`;

export class LinkDatabase {
  name = `f26-link-concurrency-${randomUUID()}`;
  started = false;

  async start() {
    success(await docker(["run", "--detach", "--name", this.name, "--network", "none",
      "--tmpfs", "/var/lib/postgresql", "--env", "POSTGRES_HOST_AUTH_METHOD=trust",
      "postgres:18.6", "postgres", "-c", "wal_level=logical"]));
    this.started = true;
    await until(async () => (await docker(["exec", this.name, "pg_isready", "-U", "postgres"])).code === 0,
      "the isolated PostgreSQL server");
    await this.sql(shim);
    await this.sql(await readFile(new URL("../supabase/schema.sql", import.meta.url), "utf8"));
    await this.sql(`insert into auth.users (id, email) values
      (${quote(ids.admin)}, 'admin@test.com'), (${quote(ids.employee)}, 'employee@test.com');`);
    await this.sql(await readFile(new URL("../supabase/seed.sql", import.meta.url), "utf8"));
    await this.sql(`insert into items (id, company_id, item_type_id, created_by) values
      (${quote(ids.bin2)}, ${quote(ids.company)}, ${quote(ids.binType)}, ${quote(ids.admin)}),
      (${quote(ids.field)}, ${quote(ids.company)}, ${quote(ids.fieldType)}, ${quote(ids.admin)}),
      (${quote(ids.truck)}, ${quote(ids.company)}, ${quote(ids.truckType)}, ${quote(ids.admin)}),
      (${quote(ids.truck2)}, ${quote(ids.company)}, ${quote(ids.truckType)}, ${quote(ids.admin)});
      insert into companies (id, name) values (${quote(ids.otherCompany)}, 'Other farm');
      insert into auth.users (id, email) values (${quote(ids.otherUser)}, 'other@test.com');
      insert into profiles (id, company_id, role) values (${quote(ids.otherUser)}, ${quote(ids.otherCompany)}, 'employee');
      insert into item_types (id, company_id, name)
      values (${quote(ids.otherChildType)}, ${quote(ids.otherCompany)}, 'Other bin');
      insert into item_types (id, company_id, name, child_type_id)
      values (${quote(ids.otherType)}, ${quote(ids.otherCompany)}, 'Other container', ${quote(ids.otherChildType)});
      insert into items (id, company_id, item_type_id, created_by) values
      (${quote(ids.otherParent)}, ${quote(ids.otherCompany)}, ${quote(ids.otherType)}, ${quote(ids.otherUser)}),
      (${quote(ids.otherChild)}, ${quote(ids.otherCompany)}, ${quote(ids.otherChildType)}, ${quote(ids.otherUser)});`);
  }

  async stop() {
    if (this.started) success(await docker(["stop", "--time", "5", this.name]));
  }

  session(sql, { user = null, label = `link-${randomUUID()}`, open = false } = {}) {
    const child = spawn("docker", ["exec", "--interactive", "--env",
      "PGOPTIONS=-c statement_timeout=20000 -c lock_timeout=15000", this.name,
      "psql", "-X", "-qAt", "--no-password", "--set", "ON_ERROR_STOP=1", "-U", "postgres"],
    { stdio: ["pipe", "pipe", "pipe"] });
    const job = { ...processResult(child), label };
    const identity = user ? `begin isolation level read committed;
      set local role authenticated; set local request.jwt.claim.sub = ${quote(user)};` : "";
    const input = `set application_name = ${quote(label)};\n${identity}\n${sql}\n`;
    if (open) child.stdin.write(input);
    else child.stdin.end(input + (user ? "commit;\n" : ""));
    return job;
  }

  async sql(sql) {
    return success(await this.session(sql).done);
  }

  async reset() {
    await this.sql(`truncate links, link_items;
      update item_types set child_type_id = null where id = ${quote(ids.binType)};`);
  }

  async blocked(jobs) {
    await until(async () => {
      for (const job of jobs) assert.equal(job.result.exited, false, job.result.stderr || "Submission finished before the lock was released");
      const count = await this.sql(`select count(*) from pg_stat_activity
        where application_name in (${jobs.map((job) => quote(job.label)).join(",")}) and wait_event_type = 'Lock';`);
      return Number(count) === jobs.length;
    }, `${jobs.length} separate sessions to wait for locks`);
  }

  async barrier(company, work) {
    const gate = this.session(`begin; select 1 from companies where id = ${quote(company)} for update;
      select 'lock-ready';`, { open: true });
    try {
      await until(() => {
        assert.equal(gate.result.exited, false, gate.result.stderr);
        return gate.result.stdout.includes("lock-ready");
      }, "the controlling transaction to acquire its company lock");
      return await work(async () => {
        gate.child.stdin.end("commit;\n");
        success(await gate.done);
      });
    } finally {
      if (!gate.child.stdin.writableEnded) gate.child.stdin.end("rollback;\n");
      success(await gate.done);
    }
  }
}
