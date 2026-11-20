import type { PGlite } from "@electric-sql/pglite";
import { saveLink } from "@/lib/links";
import { newId } from "@/lib/uuid";
import { ADMIN_ID, COMPANY_ID, EMPLOYEE_ID } from "../helpers/pgdb";
import { pgliteRest } from "../helpers/pgliteRest";
import { BIN, FIELD_TYPE, OTHER_COMPANY, OTHER_USER, clientFor, createLinkDb, draft } from "../helpers/linkFixtures";

let db: PGlite;
let typeId: string;
beforeAll(async () => {
  db = await createLinkDb();
  typeId = newId();
  await pgliteRest(db, ADMIN_ID).rpc("create_trace_type", { p_id: typeId, p_name: "Harvest", p_parent_type_id: FIELD_TYPE });
}, 30000);
afterAll(() => db.close());
const event = () => ({ ...draft([BIN]), trace_type_id: typeId });
const owner = { userId: EMPLOYEE_ID, companyId: COMPANY_ID };

it("saves a queued batch under its original employee and safely retries a lost reply", async () => {
  const batch = event();
  const saved = await saveLink(clientFor(db, EMPLOYEE_ID), batch, owner);
  expect(saved).toMatchObject({ link_id: batch.link_id, trace_type_id: typeId, linked_by: EMPLOYEE_ID, child_item_ids: [BIN] });
  expect(await saveLink(clientFor(db, EMPLOYEE_ID), batch, owner)).toEqual(saved);
});

it.each([
  [ADMIN_ID, owner],
  [OTHER_USER, owner],
  [EMPLOYEE_ID, { userId: EMPLOYEE_ID, companyId: OTHER_COMPANY }],
  [EMPLOYEE_ID, { userId: null, companyId: COMPANY_ID }],
])("rejects mismatched queued identity before saving any rows", async (user, scope) => {
  const batch = event();
  await expect(saveLink(clientFor(db, user), batch, scope as typeof owner))
    .rejects.toMatchObject({ code: "42501", message: "Sign in with the company account that captured this batch." });
  expect((await db.query("select link_id from links where link_id = $1", [batch.link_id])).rows).toEqual([]);
});

it("revokes anonymous execution", async () => {
  await expect(saveLink(clientFor(db, null), event(), owner)).rejects.toThrow(/permission denied/);
});

it("rejects a removed employee with a still-valid authentication session", async () => {
  await db.query("update profiles set removed_at = now() where id = $1", [EMPLOYEE_ID]);
  await expect(saveLink(clientFor(db, EMPLOYEE_ID), event(), owner)).rejects.toMatchObject({ code: "42501" });
});
