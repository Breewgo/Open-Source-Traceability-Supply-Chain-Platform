import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { cancelInvite, inviteEmployee, removeMember } from "@/lib/invites";
import { ADMIN_ID, COMPANY_ID, EMPLOYEE_ID, TEST_BIN_ID, as, createDb } from "../helpers/pgdb";
import { fakeAuthAdmin } from "../helpers/fakeAuthAdmin";
import { SERVICE, pgliteRest } from "../helpers/pgliteRest";

// The invite logic against the real profiles table, with Supabase Auth's real
// behaviour for repeat invites (see helpers/fakeAuthAdmin.ts).
const OTHER_COMPANY = "00000000-0000-0000-0000-00000000c0b2";
const OTHER_ADMIN = "00000000-0000-0000-0000-00000000ad02";
let db: PGlite;
let auth: ReturnType<typeof fakeAuthAdmin>;

beforeEach(async () => {
  db = await createDb();
  await db.query("insert into companies (id, name) values ($1, 'Other Farm')", [OTHER_COMPANY]);
  await db.query("insert into auth.users (id, email, last_sign_in_at) values ($1, 'boss@other.com', now())", [OTHER_ADMIN]);
  await db.query("insert into profiles (id, company_id, full_name, role) values ($1, $2, 'Other Boss', 'admin')", [OTHER_ADMIN, OTHER_COMPANY]);
  auth = fakeAuthAdmin(db, { "admin-token": ADMIN_ID, "other-token": OTHER_ADMIN });
}, 30000);
afterEach(() => db.close());

const admin = () => ({ auth: auth.auth, from: pgliteRest(db, SERVICE).from }) as never;
const invite = (email: string, token = "admin-token", fullName = "Maria Lopez") =>
  inviteEmployee({ admin: admin(), accessToken: token, input: { fullName, email, role: "employee" }, redirectTo: "https://app/set-password" });
const profileOf = async (email: string) =>
  (await db.query<{ id: string; company_id: string }>("select id, company_id from profiles where email = $1", [email])).rows[0];

it("invites someone new into the admin's company", async () => {
  expect((await invite("maria@gmail.com")).status).toBe(201);
  expect((await profileOf("maria@gmail.com")).company_id).toBe(COMPANY_ID);
  expect(auth.sent).toEqual([{ email: "maria@gmail.com", redirectTo: "https://app/set-password" }]);
});

describe("regressions from review", () => {
  it("re-sending to someone who hasn't accepted keeps their account (it used to delete it)", async () => {
    await invite("maria@gmail.com");
    const before = await profileOf("maria@gmail.com");
    expect(await invite("maria@gmail.com")).toEqual({ status: 200, body: { message: "Invite sent to maria@gmail.com again.", userId: before.id } });
    expect(await profileOf("maria@gmail.com")).toEqual(before);
    expect(auth.deleted).toEqual([]);
    expect(auth.sent).toHaveLength(2);
  });

  it("an admin at another company can't take over or delete a pending invitee", async () => {
    await invite("maria@gmail.com");
    const before = await profileOf("maria@gmail.com");
    expect(await invite("maria@gmail.com", "other-token")).toEqual({
      status: 409,
      body: { message: "maria@gmail.com already has an account.", field: "email" },
    });
    expect(await profileOf("maria@gmail.com")).toEqual(before);
    expect(auth.deleted).toEqual([]);
    expect(auth.sent).toHaveLength(1); // nothing was re-sent on the other company's behalf
  });

  it("two admins inviting the same new address at once don't delete each other's invitee", async () => {
    const [a, b] = await Promise.all([invite("maria@gmail.com"), invite("maria@gmail.com")]);
    // One creates them; the other either re-sends (200) or is told they exist (409).
    expect([a.status, b.status]).toContain(201);
    expect([200, 201, 409]).toEqual(expect.arrayContaining([a.status, b.status]));
    expect(await profileOf("maria@gmail.com")).toBeTruthy();
    expect(auth.deleted).toEqual([]);
  });

  it("an account with a profile but no saved email (made before this feature) is never deleted", async () => {
    await invite("maria@gmail.com");
    await db.query("update profiles set email = null");
    const result = await invite("maria@gmail.com");
    expect(result).toEqual({ status: 409, body: { message: "maria@gmail.com already has an account.", field: "email" } });
    expect(auth.deleted).toEqual([]);
  });

  it("never deletes an unconfirmed account it didn't create, even a brand-new one (it used to go by age)", async () => {
    // Made moments ago outside the app (e.g. in the Supabase dashboard), never confirmed, no profile.
    const id = "00000000-0000-0000-0000-0000000000a1";
    await db.query("insert into auth.users (id, email) values ($1, 'new@gmail.com')", [id]);
    await db.query("alter table profiles add constraint no_bob check (full_name <> 'Bob')"); // profile save would fail
    const result = await invite("new@gmail.com", "admin-token", "Bob");
    expect(result.status).toBe(409);
    expect(auth.deleted).toEqual([]);
    expect(auth.sent).toEqual([]);
    expect((await db.query("select 1 from auth.users where id = $1", [id])).rows).toHaveLength(1);
  });
});

it("says when someone is already on the team", async () => {
  await invite("maria@gmail.com");
  await auth.accept("maria@gmail.com");
  expect((await invite("maria@gmail.com")).body.message).toBe("maria@gmail.com is already on your team.");
});

it("undoes the account it just created when the profile can't be saved, and sends nothing", async () => {
  await db.query("alter table profiles add constraint no_bob check (full_name <> 'Bob')");
  const result = await invite("bob@gmail.com", "admin-token", "Bob");
  expect(result).toEqual({ status: 500, body: { message: "The invite couldn't be finished. Nothing was sent; try again.", field: undefined } });
  expect(auth.deleted).toEqual(auth.created);
  expect(auth.sent).toEqual([]);
  expect((await db.query("select 1 from auth.users where email = 'bob@gmail.com'")).rows).toEqual([]);
});

it("keeps the person as Pending when the email fails, so Resend can retry", async () => {
  auth.failNextInvite({ message: "Error sending invite email", status: 500 });
  const result = await invite("maria@gmail.com");
  expect(result.status).toBe(502);
  expect(result.body.message).toMatch(/Maria Lopez was added, but the email didn't send.*Press Resend/);
  expect(await profileOf("maria@gmail.com")).toBeTruthy();
  expect(auth.deleted).toEqual([]);
  expect((await invite("maria@gmail.com")).status).toBe(200);
  expect(auth.sent).toHaveLength(1);
});

describe("cancelInvite", () => {
  const cancel = (userId: string, token = "admin-token") => cancelInvite({ admin: admin(), accessToken: token, userId });

  it("cancels a pending invite, removing the account and profile", async () => {
    const { body } = await invite("maria@gmail.com");
    expect(await cancel(body.userId!)).toEqual({ status: 200, body: { message: "Invite to maria@gmail.com cancelled.", userId: undefined } });
    expect(await profileOf("maria@gmail.com")).toBeUndefined();
  });

  it("won't cancel someone who accepted, someone in another company, or yourself", async () => {
    const { body } = await invite("maria@gmail.com");
    expect((await cancel(body.userId!, "other-token")).status).toBe(404);
    await auth.accept("maria@gmail.com");
    expect((await cancel(body.userId!)).status).toBe(409);
    expect((await cancel(ADMIN_ID)).status).toBe(400);
    expect((await cancel("00000000-0000-0000-0000-000000000000")).status).toBe(404);
    expect(auth.deleted).toEqual([]);
  });

  it("needs a signed-in admin", async () => {
    expect((await cancelInvite({ admin: admin(), accessToken: null, userId: ADMIN_ID })).status).toBe(401);
    expect((await cancelInvite({ admin: admin(), accessToken: "nope", userId: ADMIN_ID })).status).toBe(401);
  });
});

describe("removeMember", () => {
  const remove = (userId: string, token: string | null = "admin-token") => removeMember({ admin: admin(), accessToken: token, userId });
  const removedAt = async (id: string) =>
    (await db.query<{ removed_at: Date | null }>("select removed_at from profiles where id = $1", [id])).rows[0]?.removed_at ?? null;
  const asEmployee = (sql: string) => as(db, EMPLOYEE_ID, (tx) => tx.query(sql));

  beforeEach(async () => {
    await db.query(
      "insert into scans (id, company_id, item_id, scanned_by, scanned_at) values (gen_random_uuid(), $1, $2, $3, now())",
      [COMPANY_ID, TEST_BIN_ID, EMPLOYEE_ID]
    );
  });

  it("blocks their sign-in and cuts off their access, but keeps them in the scan history", async () => {
    expect((await asEmployee("select id from items")).rows.length).toBeGreaterThan(0);
    const result = await remove(EMPLOYEE_ID);
    expect(result).toEqual({ status: 200, body: { message: "Demo Employee was removed from the team.", userId: undefined } });
    expect(auth.banned.has(EMPLOYEE_ID)).toBe(true);
    expect(await removedAt(EMPLOYEE_ID)).not.toBeNull();
    expect(auth.deleted).toEqual([]);

    // A still-valid session token gets nothing, and can't add scans.
    expect((await asEmployee("select id from items")).rows).toEqual([]);
    expect((await asEmployee("select id from scans")).rows).toEqual([]);
    await expect(
      asEmployee(`insert into scans (id, company_id, item_id, scanned_by, scanned_at) values (gen_random_uuid(), '${COMPANY_ID}', '${TEST_BIN_ID}', '${EMPLOYEE_ID}', now())`)
    ).rejects.toThrow(/row-level security/);

    // Their scans and name are still there for the admin; the team list marks them removed (#10).
    const scans = await as(db, ADMIN_ID, (tx) => tx.query("select s.id, p.full_name from scans s join profiles p on p.id = s.scanned_by"));
    expect(scans.rows).toEqual([expect.objectContaining({ full_name: "Demo Employee" })]);
    const team = await as(db, ADMIN_ID, (tx) => tx.query<{ id: string; removed_at: Date | null }>("select id, removed_at from team_members()"));
    expect(team.rows.filter((r) => r.removed_at === null).map((r) => r.id)).toEqual([ADMIN_ID]);
    expect(team.rows.find((r) => r.id === EMPLOYEE_ID)?.removed_at).toBeInstanceOf(Date);
  });

  it("refuses yourself, other companies, pending invites, people already removed, and non-admins", async () => {
    expect((await remove(ADMIN_ID)).status).toBe(400);
    expect((await remove(EMPLOYEE_ID, "other-token")).status).toBe(404);
    const { body } = await invite("maria@gmail.com");
    expect(await remove(body.userId!)).toEqual({
      status: 409,
      body: { message: "They haven't accepted their invite yet. Use Cancel invite instead.", field: undefined },
    });
    expect((await remove(EMPLOYEE_ID, null)).status).toBe(401);
    expect(auth.banned.size).toBe(0);
    await remove(EMPLOYEE_ID);
    expect((await remove(EMPLOYEE_ID)).status).toBe(404);
  });

  it("leaves them on the team if either step fails", async () => {
    auth.failNextUpdate({ message: "auth down" });
    expect(await remove(EMPLOYEE_ID)).toEqual({ status: 500, body: { message: "auth down", field: undefined } });
    expect(await removedAt(EMPLOYEE_ID)).toBeNull();

    await db.query("alter table profiles add constraint stay check (removed_at is null)");
    expect((await remove(EMPLOYEE_ID)).status).toBe(500);
    expect(auth.banned.has(EMPLOYEE_ID)).toBe(false); // the block was undone
  });

  it("inviting them again brings them back with the new name and role", async () => {
    await remove(EMPLOYEE_ID);
    const result = await inviteEmployee({
      admin: admin(),
      accessToken: "admin-token",
      input: { fullName: "Eve Back", email: "employee@test.com", role: "admin" },
      redirectTo: "https://app/set-password",
    });
    expect(result).toEqual({
      status: 200,
      body: { message: "Eve Back is back on your team. They can sign in with their old password.", userId: EMPLOYEE_ID },
    });
    expect(auth.banned.has(EMPLOYEE_ID)).toBe(false);
    expect(await removedAt(EMPLOYEE_ID)).toBeNull();
    const { rows } = await db.query("select full_name, role from profiles where id = $1", [EMPLOYEE_ID]);
    expect(rows[0]).toEqual({ full_name: "Eve Back", role: "admin" });
    expect((await asEmployee("select id from items")).rows.length).toBeGreaterThan(0);
    expect(auth.sent).toEqual([]); // they already have a password
  });

  it("someone removed before accepting gets a fresh invite when brought back", async () => {
    const { body } = await invite("maria@gmail.com");
    await db.query("update profiles set removed_at = now() where id = $1", [body.userId]);
    expect((await invite("maria@gmail.com")).body.message).toBe("Maria Lopez is back on your team. Invite sent to maria@gmail.com again.");
    expect(auth.sent).toHaveLength(2);
  });
});

describe("review 3", () => {
  const as_ = (input: { fullName: string; email: string; role: "admin" | "employee" }, token = "admin-token") =>
    inviteEmployee({ admin: admin(), accessToken: token, input, redirectTo: "https://app/set-password" });
  const profileRow = async (id: string) =>
    (await db.query<{ full_name: string; role: string; email: string | null; removed_at: Date | null }>(
      "select full_name, role, email, removed_at from profiles where id = $1",
      [id]
    )).rows[0];

  it("a removed admin can't use the invite or team routes, even while their token still works", async () => {
    const { body } = await invite("maria@gmail.com");
    await db.query("update profiles set removed_at = now() where id = $1", [ADMIN_ID]);
    const refused = { status: 403, body: { message: "Only admins can manage invites.", field: undefined } };
    expect(await invite("eli@gmail.com")).toEqual(refused);
    expect(await cancelInvite({ admin: admin(), accessToken: "admin-token", userId: body.userId! })).toEqual(refused);
    expect(await removeMember({ admin: admin(), accessToken: "admin-token", userId: EMPLOYEE_ID })).toEqual(refused);
    expect(auth.sent).toHaveLength(1); // only the invite from before
    expect(auth.deleted).toEqual([]);
    expect(auth.banned.size).toBe(0);
  });

  it("re-sending a pending invite saves a corrected name and role", async () => {
    const { body } = await invite("maria@gmail.com");
    const result = await as_({ fullName: "María López", email: "maria@gmail.com", role: "admin" });
    expect(result.status).toBe(200);
    expect(await profileRow(body.userId!)).toMatchObject({ full_name: "María López", role: "admin" });
    expect(auth.sent).toHaveLength(2);
  });

  it("if bringing someone back fails halfway, they stay blocked and removed", async () => {
    await removeMember({ admin: admin(), accessToken: "admin-token", userId: EMPLOYEE_ID });
    await db.query("alter table profiles add constraint no_bob check (full_name <> 'Bob') not valid");
    const result = await as_({ fullName: "Bob", email: "employee@test.com", role: "employee" });
    expect(result).toEqual({ status: 500, body: { message: "employee@test.com couldn't be brought back. Nothing changed; try again.", field: undefined } });
    expect(auth.banned.has(EMPLOYEE_ID)).toBe(true);
    expect((await profileRow(EMPLOYEE_ID)).removed_at).not.toBeNull();
  });

  it("fills in emails for accounts made before invites (and the seed has them), so they can be brought back", async () => {
    expect((await profileRow(EMPLOYEE_ID)).email).toBe("employee@test.com"); // from seed.sql
    // An older project: profiles without emails, then the "Account invites" section runs.
    await db.query("update profiles set email = null");
    await db.query("update auth.users set email = 'Employee@Test.com' where id = $1", [EMPLOYEE_ID]);
    const schema = readFileSync(join(process.cwd(), "supabase/schema.sql"), "utf8");
    await db.exec(schema.slice(schema.indexOf("-- Account invites")));
    expect((await profileRow(EMPLOYEE_ID)).email).toBe("employee@test.com");
    expect((await profileRow(ADMIN_ID)).email).toBe("admin@test.com");

    await removeMember({ admin: admin(), accessToken: "admin-token", userId: EMPLOYEE_ID });
    const back = await as_({ fullName: "Demo Employee", email: "employee@test.com", role: "employee" });
    expect(back.body.message).toBe("Demo Employee is back on your team. They can sign in with their old password.");
    expect((await profileRow(EMPLOYEE_ID)).removed_at).toBeNull();
  });
});
