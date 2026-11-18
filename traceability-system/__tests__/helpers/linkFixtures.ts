import type { PGlite } from "@electric-sql/pglite";
import { newLinkDraft } from "@/lib/links";
import { ADMIN_ID, COMPANY_ID, TEST_BIN_ID, createDb } from "./pgdb";
import { pgliteRest } from "./pgliteRest";

export const BIN = TEST_BIN_ID;
export const BIN2 = "bbbbbbbb-0000-4000-8000-000000000002";
export const FIELD = "ffffffff-0000-4000-8000-000000000001";
export const TRUCK = "cccccccc-0000-4000-8000-000000000001";
export const BIN_TYPE = "00000000-0000-0000-0000-0000000000b1";
export const FIELD_TYPE = "00000000-0000-0000-0000-0000000000f1";
export const TRUCK_TYPE = "00000000-0000-0000-0000-0000000000a1";
export const OTHER_COMPANY = "dddddddd-0000-4000-8000-000000000001";
export const OTHER_USER = "dddddddd-0000-4000-8000-000000000002";
export const OTHER_TYPE = "dddddddd-0000-4000-8000-000000000003";
export const OTHER_ITEM = "dddddddd-0000-4000-8000-000000000004";

export const clientFor = (db: PGlite, userId: string | null = ADMIN_ID) => pgliteRest(db, userId) as never;
export const draft = (children = [BIN, BIN2]) => newLinkDraft({
  parentItemId: FIELD, childItemIds: children, now: new Date("2026-11-01T10:15:00-08:00"),
  details: { note: "Harvest", weight: 850 },
});

export async function createLinkDb() {
  const db = await createDb();
  await db.query("insert into items (id, company_id, item_type_id, created_by) values ($1, $4, $5, $8), ($2, $4, $6, $8), ($3, $4, $7, $8)",
    [BIN2, FIELD, TRUCK, COMPANY_ID, BIN_TYPE, FIELD_TYPE, TRUCK_TYPE, ADMIN_ID]);
  await db.query("insert into companies (id, name) values ($1, 'Other company')", [OTHER_COMPANY]);
  await db.query("insert into auth.users (id, email) values ($1, 'other@test.com')", [OTHER_USER]);
  await db.query("insert into profiles (id, company_id, role) values ($1, $2, 'admin')", [OTHER_USER, OTHER_COMPANY]);
  await db.query("insert into item_types (id, company_id, name) values ($1, $2, 'Other bin')", [OTHER_TYPE, OTHER_COMPANY]);
  await db.query("insert into items (id, company_id, item_type_id, created_by) values ($1, $2, $3, $4)",
    [OTHER_ITEM, OTHER_COMPANY, OTHER_TYPE, OTHER_USER]);
  return db;
}
