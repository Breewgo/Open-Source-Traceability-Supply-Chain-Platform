import type { PGlite } from "@electric-sql/pglite";
import { newId } from "@/lib/uuid";
import { ADMIN_ID, EMPLOYEE_ID, as } from "../helpers/pgdb";
import { pgliteRest } from "../helpers/pgliteRest";
import { FIELD_TYPE, OTHER_ITEM, OTHER_USER, createLinkDb, draft } from "../helpers/linkFixtures";

let db: PGlite;
let id: string;
beforeEach(async () => {
  db = await createLinkDb();
  id = newId();
  await pgliteRest(db, ADMIN_ID).rpc("create_trace_type", { p_id: id, p_name: "Harvest", p_parent_type_id: FIELD_TYPE });
}, 30000);
afterEach(() => db.close());
const save = (user: string | null, parent = draft().parent_item_id) => {
  const event = draft();
  return pgliteRest(db, user).rpc("create_trace_link", { p_trace_type_id: id,
    p_link_id: event.link_id, p_parent_item_id: parent, p_child_item_ids: event.child_item_ids,
    p_location_id: null, p_details: {}, p_linked_at: event.linked_at });
};

it("lets employees record instances but reserves type creation/removal for admins", async () => {
  expect((await save(EMPLOYEE_ID)).error).toBeNull();
  for (const [fn, args] of [
    ["create_trace_type", { p_id: newId(), p_name: "Other", p_parent_type_id: FIELD_TYPE }],
    ["remove_trace_type", { p_id: id }],
  ] as const) {
    expect((await pgliteRest(db, EMPLOYEE_ID).rpc(fn, args)).error).toMatchObject({ code: "42501" });
  }
});

it("hides definitions and events from other companies and rejects foreign references", async () => {
  await save(ADMIN_ID);
  for (const fn of ["list_trace_types", "list_trace_data"]) {
    expect(await pgliteRest(db, OTHER_USER).rpc(fn)).toEqual({ data: [], error: null });
  }
  expect((await save(OTHER_USER)).error).toMatchObject({ code: "42501" });
  expect((await save(ADMIN_ID, OTHER_ITEM)).error).toMatchObject({ code: "22023" });
  expect((await pgliteRest(db, OTHER_USER).rpc("remove_trace_type", { p_id: id })).error)
    .toMatchObject({ code: "42501" });
});

it("revokes anonymous access to every new table/function", async () => {
  for (const fn of ["list_trace_types", "list_trace_data"]) {
    expect((await pgliteRest(db, null).rpc(fn)).error?.message).toMatch(/permission denied/);
  }
  expect((await save(null)).error?.message).toMatch(/permission denied/);
  expect((await pgliteRest(db, null).rpc("create_trace_type", {
    p_id: newId(), p_name: "Other", p_parent_type_id: FIELD_TYPE,
  })).error?.message).toMatch(/permission denied/);
  expect((await pgliteRest(db, null).rpc("remove_trace_type", { p_id: id })).error?.message).toMatch(/permission denied/);
  await expect(as(db, null, (tx) => tx.query("select * from trace_types"))).rejects.toThrow(/permission denied/);
});

it("blocks direct writes that bypass checked type management", async () => {
  for (const user of [ADMIN_ID, EMPLOYEE_ID]) {
    for (const sql of ["insert into trace_types (id) values ($1)",
      "update trace_types set name = 'Forged' where id = $1", "delete from trace_types where id = $1"]) {
      await expect(as(db, user, (tx) => tx.query(sql, [id]))).rejects.toThrow(/permission denied/);
    }
  }
});

it("blocks removed accounts even with an unexpired login", async () => {
  await db.query("update profiles set removed_at = now() where id = $1", [ADMIN_ID]);
  expect((await pgliteRest(db, ADMIN_ID).rpc("list_trace_types")).data).toEqual([]);
  expect((await pgliteRest(db, ADMIN_ID).rpc("list_trace_data")).data).toEqual([]);
  expect((await save(ADMIN_ID)).error).toMatchObject({ code: "42501" });
  expect((await pgliteRest(db, ADMIN_ID).rpc("remove_trace_type", { p_id: id })).error).toMatchObject({ code: "42501" });
});
