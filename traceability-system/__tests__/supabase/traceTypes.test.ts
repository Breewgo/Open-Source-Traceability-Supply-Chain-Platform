import type { PGlite } from "@electric-sql/pglite";
import { newId } from "@/lib/uuid";
import { ADMIN_ID, as } from "../helpers/pgdb";
import { pgliteRest } from "../helpers/pgliteRest";
import { BIN_TYPE, FIELD_TYPE, OTHER_TYPE, OTHER_USER, TRUCK_TYPE, createLinkDb } from "../helpers/linkFixtures";

let db: PGlite;
beforeEach(async () => { db = await createLinkDb(); }, 30000);
afterEach(() => db.close());
const create = (name = "Harvest", parent = FIELD_TYPE, id = newId(), user = ADMIN_ID) =>
  pgliteRest(db, user).rpc("create_trace_type", { p_id: id, p_name: name, p_parent_type_id: parent });

it("saves a trimmed named trace and derives its configured child type", async () => {
  const id = newId();
  expect(await create("  Harvest  ", FIELD_TYPE, id)).toEqual({
    data: { id, name: "Harvest", parent_type_id: FIELD_TYPE }, error: null,
  });
  const listed = await pgliteRest(db, ADMIN_ID).rpc("list_trace_types");
  expect(listed).toEqual({ data: [{ id, name: "Harvest", parent_type_id: FIELD_TYPE,
    parent_name: "Field", child_type_id: BIN_TYPE, child_name: "Bin", instance_count: 0 }], error: null });
});

it("retries one identity without duplicates and rejects changed identity payloads", async () => {
  const id = newId();
  const original = await create("Harvest", FIELD_TYPE, id);
  expect(await create("Harvest", FIELD_TYPE, id)).toEqual(original);
  for (const [name, parent] of [["Other", FIELD_TYPE], ["Harvest", TRUCK_TYPE]]) {
    expect((await create(name, parent, id)).error).toMatchObject({ code: "23505", message: expect.stringContaining("different data") });
  }
  expect((await db.query("select count(*)::int as n from trace_types")).rows).toEqual([{ n: 1 }]);
});

it("rejects case-insensitive duplicate names even from different open forms", async () => {
  await create();
  expect((await create("harvest")).error).toMatchObject({ code: "23505" });
  expect((await create("HARVEST")).error).toMatchObject({ code: "23505" });
});

it.each(["", "  ", "x".repeat(65)])("rejects invalid trace name %p", async (name) => {
  expect((await create(name)).error).toMatchObject({ code: "22023" });
  expect((await db.query("select * from trace_types")).rows).toEqual([]);
});

it.each([BIN_TYPE, OTHER_TYPE, "99999999-0000-4000-8000-000000000001"])(
  "rejects missing, foreign, or childless parent type %s", async (parent) => {
    expect((await create("Harvest", parent)).error).toMatchObject({ code: "22023" });
  },
);

it("allows identical names in separate companies without allowing identity theft", async () => {
  await db.query("update item_types set child_type_id = id where id = $1", [OTHER_TYPE]);
  const id = newId();
  await create("Harvest", FIELD_TYPE, id);
  expect((await create("Harvest", OTHER_TYPE, newId(), OTHER_USER)).error).toBeNull();
  expect((await create("Harvest", OTHER_TYPE, id, OTHER_USER)).error).toMatchObject({ code: "42501" });
});

it("removes an unused type and protects the referenced parent item type", async () => {
  const id = newId();
  await create("Harvest", FIELD_TYPE, id);
  await expect(db.query("delete from item_types where id = $1", [FIELD_TYPE])).rejects.toThrow(/foreign key/);
  expect((await pgliteRest(db, ADMIN_ID).rpc("remove_trace_type", { p_id: id })).error).toBeNull();
  expect((await as(db, ADMIN_ID, (tx) => tx.query("select * from trace_types"))).rows).toEqual([]);
});
