import type { PGlite } from "@electric-sql/pglite";
import { cancelInvite, inviteEmployee } from "@/lib/invites";
import { ADMIN_ID, COMPANY_ID, createDb } from "../helpers/pgdb";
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
