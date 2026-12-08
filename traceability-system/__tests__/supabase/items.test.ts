import type { PGlite } from "@electric-sql/pglite";
import { registerItem } from "@/lib/items";
import { newLinkDraft, saveLink } from "@/lib/links";
import { deleteObjectRecord, updateObjectRecord } from "@/lib/objectRecords";
import { FIELD_TYPE } from "../helpers/linkFixtures";
import { ADMIN_ID, COMPANY_ID, EMPLOYEE_ID, TEST_BIN_ID, as, createDb } from "../helpers/pgdb";
import { pgliteClient } from "../helpers/pgliteClient";
import { pgliteRest } from "../helpers/pgliteRest";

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
  expect(types.rows.map((r) => r.name)).toEqual(["Bin", "Field", "Juice Batch", "Route", "Truck"]);
  const anon = await as(db, null, (tx) => tx.query("select name from item_types"));
  expect(anon.rows).toEqual([]);
});

it("lets admins edit and delete unlinked instances while protecting concurrent changes and employee-owned records", async () => {
  const employee = pgliteRest(db, EMPLOYEE_ID) as never;
  const admin = pgliteRest(db, ADMIN_ID) as never;
  const data = { bin_name: "Old Bin" };
  const id = await registerItem(employee, { itemTypeId: BIN_TYPE, data, userId: EMPLOYEE_ID, companyId: COMPANY_ID });
  const record = { id, created_at: "2026-11-06T18:00:00+00:00", data };
  await expect(deleteObjectRecord(employee, BIN_TYPE, id)).rejects.toThrow("No instance was deleted");
  await updateObjectRecord(admin, BIN_TYPE, record, { bin_name: "East Bin" });
  await expect(updateObjectRecord(admin, BIN_TYPE, record, { bin_name: "West Bin" })).rejects.toThrow("This record changed");
  expect((await db.query("select data from items where id = $1", [id])).rows).toEqual([{ data: { bin_name: "East Bin" } }]);
  await deleteObjectRecord(admin, BIN_TYPE, id);
  expect((await db.query("select id from items where id = $1", [id])).rows).toEqual([]);
});

it("rejects deletion of either end of a recorded trace without removing its history", async () => {
  const admin = pgliteRest(db, ADMIN_ID) as never;
  const parent = await registerItem(admin, { itemTypeId: FIELD_TYPE, data: {}, userId: ADMIN_ID, companyId: COMPANY_ID });
  const link = await saveLink(admin, newLinkDraft({ parentItemId: parent, childItemIds: [TEST_BIN_ID] }));
  await expect(deleteObjectRecord(admin, FIELD_TYPE, parent)).rejects.toThrow("used by a trace or shipment record");
  await expect(deleteObjectRecord(admin, BIN_TYPE, TEST_BIN_ID)).rejects.toThrow("used by a trace or shipment record");
  expect((await db.query("select link_id from links where link_id = $1", [link.link_id])).rows).toEqual([{ link_id: link.link_id }]);
});
