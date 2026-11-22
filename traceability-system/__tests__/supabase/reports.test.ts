import type { PGlite } from "@electric-sql/pglite";
import { ADMIN_ID, COMPANY_ID, EMPLOYEE_ID, TEST_BIN_ID, as, createDb } from "../helpers/pgdb";

// Reports (#16 customer reports, #11 employee help) against the real schema and RLS.

let db: PGlite;
const OTHER_COMPANY = "00000000-0000-0000-0000-0000000000c2";
const OTHER_ADMIN = "aaaaaaaa-0000-4000-8000-0000000000c2";
const OTHER_BIN = "00000000-0000-0000-0000-0000000c2b01";

beforeAll(async () => {
  db = await createDb();
  await db.query("insert into companies (id, name) values ($1, 'Other Farm')", [OTHER_COMPANY]);
  await db.query("insert into auth.users (id, email, last_sign_in_at) values ($1, 'boss@other.com', now())", [OTHER_ADMIN]);
  await db.query("insert into profiles (id, company_id, full_name, role) values ($1, $2, 'Other Boss', 'admin')", [OTHER_ADMIN, OTHER_COMPANY]);
  const type = await db.query<{ id: string }>("insert into item_types (company_id, name) values ($1, 'Crate') returning id", [OTHER_COMPANY]);
  await db.query("insert into items (id, company_id, item_type_id) values ($1, $2, $3)", [OTHER_BIN, OTHER_COMPANY, type.rows[0].id]);
}, 30_000); // loading the whole schema can be slow when every suite runs at once
afterAll(() => db.close());
beforeEach(() => db.query("delete from reports"));

type Row = Record<string, unknown>;
const call = <T = Row>(userId: string | null, sql: string, params: unknown[] = []) =>
  as(db, userId, (tx) => tx.query<T>(sql, params)).then((r) => r.rows);
const customer = (item: string, category = "quality", message = "Bruised arils", contact: string | null = null) =>
  call(null, "select public.submit_customer_report($1, $2, $3, $4) as id", [item, category, message, contact]);
const help = (userId: string, category = "wrong_scan", message = "Scanned bin 1001 twice", item: string | null = null) =>
  call(userId, "select public.submit_help_request($1, $2, $3) as id", [category, message, item]);
const inbox = (userId: string) => call<Row>(userId, "select * from public.company_reports()");

describe("customer reports (#16)", () => {
  it("anyone can report a problem with a product, and it goes to that product's company", async () => {
    await customer(TEST_BIN_ID, "damaged", "  Juice tasted fizzy  ", "  Pat@Example.com ");
    const rows = await inbox(ADMIN_ID);
    expect(rows).toEqual([
      expect.objectContaining({
        source: "customer",
        item_id: TEST_BIN_ID,
        item_type: "Bin",
        category: "damaged",
        message: "Juice tasted fizzy",
        contact: "pat@example.com",
        submitted_by_name: null,
        status: "new",
      }),
    ]);
    expect(await inbox(OTHER_ADMIN)).toEqual([]); // other companies never see it
  });

  it("checks every field", async () => {
    await expect(customer("00000000-0000-0000-0000-00000000dead")).rejects.toThrow("That product wasn't found.");
    await expect(customer(TEST_BIN_ID, "wrong_scan")).rejects.toThrow("Choose what went wrong.");
    await expect(customer(TEST_BIN_ID, "quality", "   ")).rejects.toThrow("Tell us what happened.");
    await expect(customer(TEST_BIN_ID, "quality", "\n\t \r\n")).rejects.toThrow("Tell us what happened."); // any whitespace, not just spaces
    await expect(customer(TEST_BIN_ID, "quality", "x".repeat(1001))).rejects.toThrow("under 1000");
    await expect(customer(TEST_BIN_ID, "quality", "ok", "not an email")).rejects.toThrow("That email doesn't look right.");
    await expect(customer(TEST_BIN_ID, "quality", "ok", "x@y.co?bcc=z@evil.com")).rejects.toThrow("That email doesn't look right.");
    expect(await inbox(ADMIN_ID)).toEqual([]);
  });

  it("allows 5 reports per product per hour, so the inbox can't be flooded", async () => {
    for (let i = 0; i < 5; i++) await customer(TEST_BIN_ID);
    await expect(customer(TEST_BIN_ID)).rejects.toThrow(/a lot of reports/);
    await db.query("update reports set created_at = now() - interval '2 hours'");
    await expect(customer(TEST_BIN_ID)).resolves.toHaveLength(1);
  });

  it("nobody can read or write the table directly, not even signed in", async () => {
    await customer(TEST_BIN_ID);
    for (const user of [null, EMPLOYEE_ID, ADMIN_ID]) {
      await expect(call(user, "select * from reports")).rejects.toThrow(/permission denied/);
      await expect(call(user, "insert into reports (company_id, source, category, message) values ($1, 'customer', 'other', 'x')", [COMPANY_ID])).rejects.toThrow(/permission denied/);
      await expect(call(user, "update reports set status = 'resolved'")).rejects.toThrow(/permission denied/);
    }
  });
});

describe("employee help requests (#11)", () => {
  it("an employee asks for help, optionally about one of the company's items, and sees their own requests", async () => {
    await help(EMPLOYEE_ID, "wrong_scan", "Scanned the wrong bin", TEST_BIN_ID);
    await help(EMPLOYEE_ID, "app_problem", "Camera froze");
    const mine = await call(EMPLOYEE_ID, "select category, message, status from public.my_help_requests()");
    expect(mine).toEqual([
      { category: "app_problem", message: "Camera froze", status: "new" },
      { category: "wrong_scan", message: "Scanned the wrong bin", status: "new" },
    ]);
    expect(await call(ADMIN_ID, "select * from public.my_help_requests()")).toEqual([]); // only your own
    const rows = await inbox(ADMIN_ID);
    expect(rows.map((r) => [r.source, r.submitted_by_name, r.item_type])).toEqual([
      ["employee", "Demo Employee", null],
      ["employee", "Demo Employee", "Bin"],
    ]);
  });

  it("checks the request, and refuses items from another company and visitors who aren't signed in", async () => {
    await expect(help(EMPLOYEE_ID, "quality")).rejects.toThrow("Choose what the problem is.");
    await expect(help(EMPLOYEE_ID, "other", "")).rejects.toThrow("Describe what happened.");
    await expect(help(EMPLOYEE_ID, "other", "\n\t")).rejects.toThrow("Describe what happened.");
    await expect(help(EMPLOYEE_ID, "other", "x".repeat(1001))).rejects.toThrow("under 1000");
    await expect(help(EMPLOYEE_ID, "other", "hi", OTHER_BIN)).rejects.toThrow("That item wasn't found.");
    await expect(call(null, "select public.submit_help_request('other', 'hi')")).rejects.toThrow(/permission denied/);
    await expect(call(null, "select * from public.my_help_requests()")).rejects.toThrow(/permission denied/);
  });

  it("a removed employee can't send requests (their token may still work for a while)", async () => {
    await db.query("update profiles set removed_at = now() where id = $1", [EMPLOYEE_ID]);
    try {
      await expect(help(EMPLOYEE_ID)).rejects.toThrow("Sign in again to send a request.");
    } finally {
      await db.query("update profiles set removed_at = null where id = $1", [EMPLOYEE_ID]);
    }
  });

  it("limits each person to 20 requests an hour", async () => {
    for (let i = 0; i < 20; i++) await help(EMPLOYEE_ID);
    await expect(help(EMPLOYEE_ID)).rejects.toThrow(/a lot of requests/);
  });
});

describe("the admin inbox", () => {
  it("only admins can list reports and change their status", async () => {
    await customer(TEST_BIN_ID);
    await expect(inbox(EMPLOYEE_ID)).rejects.toThrow("Only admins can see reports.");
    const [{ id }] = await inbox(ADMIN_ID);
    await expect(call(EMPLOYEE_ID, "select public.set_report_status($1, 'resolved')", [id])).rejects.toThrow("Only admins can update reports.");
    await expect(call(null, "select * from public.company_reports()")).rejects.toThrow(/permission denied/);
  });

  it("resolving records who and when; reopening clears it", async () => {
    await help(EMPLOYEE_ID);
    const [{ id }] = await inbox(ADMIN_ID);
    expect(await call(ADMIN_ID, "select public.set_report_status($1, 'resolved') as ok", [id])).toEqual([{ ok: true }]);
    const [resolved] = await inbox(ADMIN_ID);
    expect(resolved).toMatchObject({ status: "resolved", resolved_by_name: "Demo Admin" });
    expect(resolved.resolved_at).toBeInstanceOf(Date);
    expect((await call(EMPLOYEE_ID, "select status from public.my_help_requests()"))[0]).toEqual({ status: "resolved" });

    await call(ADMIN_ID, "select public.set_report_status($1, 'new')", [id]);
    expect((await inbox(ADMIN_ID))[0]).toMatchObject({ status: "new", resolved_at: null, resolved_by_name: null });
    await expect(call(ADMIN_ID, "select public.set_report_status($1, 'done')", [id])).rejects.toThrow("Unknown status.");
  });

  it("lists open reports before resolved ones, so the 500 cap never hides open work", async () => {
    await help(EMPLOYEE_ID, "other", "older one");
    await db.query("update reports set created_at = now() - interval '1 day' where message = 'older one'");
    await help(EMPLOYEE_ID, "other", "newer one");
    const newer = (await inbox(ADMIN_ID)).find((r) => r.message === "newer one")!;
    await call(ADMIN_ID, "select public.set_report_status($1, 'resolved')", [newer.id]);
    expect((await inbox(ADMIN_ID)).map((r) => r.message)).toEqual(["older one", "newer one"]);
  });

  it("an admin can't change another company's report", async () => {
    await customer(OTHER_BIN);
    const [{ id }] = await inbox(OTHER_ADMIN);
    expect(await call(ADMIN_ID, "select public.set_report_status($1, 'resolved') as ok", [id])).toEqual([{ ok: false }]);
    expect((await inbox(OTHER_ADMIN))[0]).toMatchObject({ status: "new" });
  });

  it("a deleted item leaves its reports in place", async () => {
    const type = await db.query<{ id: string }>("insert into item_types (company_id, name) values ($1, 'Temp') returning id", [COMPANY_ID]);
    const item = await db.query<{ id: string }>("insert into items (id, company_id, item_type_id) values (gen_random_uuid(), $1, $2) returning id", [COMPANY_ID, type.rows[0].id]);
    await customer(item.rows[0].id);
    await db.query("delete from items where id = $1", [item.rows[0].id]);
    expect((await inbox(ADMIN_ID))[0]).toMatchObject({ item_id: null, item_type: null, message: "Bruised arils" });
  });
});
