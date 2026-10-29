import type { PGlite } from "@electric-sql/pglite";
import { registerItem } from "@/lib/items";
import { ADMIN_ID, COMPANY_ID, EMPLOYEE_ID, as, createDb } from "../helpers/pgdb";
import { pgliteClient } from "../helpers/pgliteClient";

const BIN_TYPE = "00000000-0000-0000-0000-0000000000b1";
let db: PGlite;
beforeAll(async () => {
  db = await createDb();
}, 30000);
afterAll(() => db.close());

it("lets an employee register an item for their company", async () => {
  const id = await registerItem(pgliteClient(db, EMPLOYEE_ID) as never, {
    itemTypeId: BIN_TYPE,
    data: { harvest_date: "2026-10-28", weight_lbs: 900 },
    userId: EMPLOYEE_ID,
    companyId: COMPANY_ID,
  });
  const { rows } = await db.query<{ created_by: string; data: unknown }>("select created_by, data from items where id = $1", [id]);
  expect(rows).toEqual([{ created_by: EMPLOYEE_ID, data: { harvest_date: "2026-10-28", weight_lbs: 900 } }]);
});

it("won't register an item in someone else's name", async () => {
  await expect(
    registerItem(pgliteClient(db, EMPLOYEE_ID) as never, { itemTypeId: BIN_TYPE, data: {}, userId: ADMIN_ID, companyId: COMPANY_ID })
  ).rejects.toThrow(/row-level security/);
});

it("won't let anonymous visitors register items", async () => {
  await expect(
    registerItem(pgliteClient(db, null) as never, { itemTypeId: BIN_TYPE, data: {}, userId: EMPLOYEE_ID, companyId: COMPANY_ID })
  ).rejects.toThrow();
});

it("lets employees read their company's item types and fields (the form needs them)", async () => {
  const types = await as(db, EMPLOYEE_ID, (tx) => tx.query<{ name: string }>("select name from item_types order by name"));
  expect(types.rows.map((r) => r.name)).toEqual(["Bin", "Field", "Juice Batch", "Truck"]);
  const anon = await as(db, null, (tx) => tx.query("select name from item_types"));
  expect(anon.rows).toEqual([]);
});
