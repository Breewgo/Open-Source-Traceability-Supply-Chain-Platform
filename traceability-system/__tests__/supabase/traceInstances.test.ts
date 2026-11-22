import type { PGlite } from "@electric-sql/pglite";
import { saveLink } from "@/lib/links";
import { newId } from "@/lib/uuid";
import { ADMIN_ID, EMPLOYEE_ID } from "../helpers/pgdb";
import { pgliteRest } from "../helpers/pgliteRest";
import { BIN, BIN2, FIELD, FIELD_TYPE, TRUCK, clientFor, createLinkDb, draft } from "../helpers/linkFixtures";

let db: PGlite;
let typeId: string;
beforeEach(async () => {
  db = await createLinkDb();
  typeId = newId();
  await pgliteRest(db, ADMIN_ID).rpc("create_trace_type", { p_id: typeId, p_name: "Harvest", p_parent_type_id: FIELD_TYPE });
}, 30000);
afterEach(() => db.close());
const save = (event = draft(), type = typeId, user = EMPLOYEE_ID) => pgliteRest(db, user).rpc("create_trace_link", {
  p_trace_type_id: type, p_link_id: event.link_id, p_parent_item_id: event.parent_item_id,
  p_child_item_ids: event.child_item_ids, p_location_id: event.location_id,
  p_details: event.details, p_linked_at: event.linked_at,
});

it("creates one typed event with all children, actor and event/sync times", async () => {
  const event = draft();
  const result = await save(event);
  expect(result.error).toBeNull();
  expect(result.data).toMatchObject({ ...event, trace_type_id: typeId, linked_by: EMPLOYEE_ID,
    linked_at: "2026-11-01T18:15:00+00:00", child_count: 2, synced_at: expect.any(String) });
  expect((await db.query("select child_item_id from link_items order by child_item_id")).rows)
    .toEqual([BIN, BIN2].sort().map((child_item_id) => ({ child_item_id })));
  expect(await save(event)).toEqual(result);
  await db.query("update item_types set child_type_id = null where id = $1", [FIELD_TYPE]);
  expect(await save(event)).toEqual(result);
});

it("prevents removing a trace that has instances at both RPC and foreign-key boundaries", async () => {
  await save();
  expect((await pgliteRest(db, ADMIN_ID).rpc("remove_trace_type", { p_id: typeId })).error)
    .toMatchObject({ code: "23503", message: "This trace has instances and cannot be removed." });
  await expect(db.query("delete from trace_types where id = $1", [typeId])).rejects.toThrow(/foreign key/);
});

it("rejects another parent type and an unknown trace without partial writes", async () => {
  expect((await save({ ...draft(), parent_item_id: TRUCK })).error).toMatchObject({ code: "22023" });
  expect((await save(draft(), newId())).error).toMatchObject({ code: "42501" });
  expect((await db.query("select * from links")).rows).toEqual([]);
  expect((await db.query("select * from link_items")).rows).toEqual([]);
});

it("does not let retries change a saved type or claim an uncategorized event", async () => {
  const event = draft();
  await save(event);
  const secondType = newId();
  await pgliteRest(db, ADMIN_ID).rpc("create_trace_type", { p_id: secondType, p_name: "Other", p_parent_type_id: FIELD_TYPE });
  expect((await save(event, secondType)).error).toMatchObject({ code: "23505" });
  const old = draft();
  await saveLink(clientFor(db, EMPLOYEE_ID), old);
  expect((await save(old)).error).toMatchObject({ code: "23505" });
});

it("rejects altered payloads and another actor while preserving the original", async () => {
  const event = draft();
  const original = await save(event);
  expect((await save({ ...event, details: { note: "changed" } })).error).toMatchObject({ code: "23505" });
  expect((await save(event, typeId, ADMIN_ID)).error).toMatchObject({ code: "42501" });
  expect(await save(event)).toEqual(original);
});

it("lists typed and uncategorized events with complete children and location metadata", async () => {
  await save();
  const old = await saveLink(clientFor(db), draft([BIN]));
  const result = await pgliteRest(db, ADMIN_ID).rpc("list_trace_data");
  expect(result.error).toBeNull();
  const records = result.data as { link_id: string; trace_type_id: string | null }[];
  expect(records).toHaveLength(2);
  expect(records.find((r) => r.trace_type_id === typeId)).toMatchObject({
    parent: { id: FIELD, type_name: "Field" },
    children: [BIN, BIN2].sort().map((id) => ({ id, type_name: "Bin" })),
    actor_name: "Demo Employee", location_name: null,
  });
  expect(records.find((r) => r.link_id === old.link_id)?.trace_type_id).toBeNull();
  expect((await pgliteRest(db, ADMIN_ID).rpc("list_trace_types")).data)
    .toEqual([expect.objectContaining({ instance_count: 1 })]);
});

it("paginates deterministically without losing events sharing a timestamp", async () => {
  const events = Array.from({ length: 4 }, () => draft([BIN]));
  for (const event of events) await save(event);
  const first = await pgliteRest(db, ADMIN_ID).rpc("list_trace_data", { p_limit: 2 });
  const firstRows = first.data as { link_id: string }[];
  const second = await pgliteRest(db, ADMIN_ID).rpc("list_trace_data", { p_limit: 2, p_after: firstRows[1].link_id });
  const secondRows = second.data as { link_id: string }[];
  expect([...firstRows, ...secondRows].map((r) => r.link_id)).toEqual(events.map((e) => e.link_id).sort());
  expect((await pgliteRest(db, ADMIN_ID).rpc("list_trace_data", { p_after: secondRows[1].link_id })).data).toEqual([]);
});

it("rolls back both the event and its children if trace association fails", async () => {
  await db.exec(`create function reject_trace_assignment() returns trigger language plpgsql as $$
    begin raise exception 'Trace association failed'; end; $$;
    create trigger reject_trace_assignment before update of trace_type_id on links
    for each row execute function reject_trace_assignment();`);
  expect((await save()).error?.message).toBe("Trace association failed");
  expect((await db.query("select * from links")).rows).toEqual([]);
  expect((await db.query("select * from link_items")).rows).toEqual([]);
});
