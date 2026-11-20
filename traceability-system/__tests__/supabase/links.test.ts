import type { PGlite } from "@electric-sql/pglite";
import { fetchItemLinks, fetchLink, newLinkDraft, newLocationDraft, saveLink, saveLocation } from "@/lib/links";
import { ADMIN_ID, EMPLOYEE_ID } from "../helpers/pgdb";
import { BIN, BIN2, BIN_TYPE, FIELD, FIELD_TYPE, TRUCK, clientFor, createLinkDb, draft } from "../helpers/linkFixtures";

let db: PGlite;
const TRUCK2 = "cccccccc-0000-4000-8000-000000000002";
beforeEach(async () => {
  db = await createLinkDb();
  await db.query(`insert into items (id, company_id, item_type_id, created_by)
    select $1, company_id, item_type_id, created_by from items where id = $2`, [TRUCK2, TRUCK]);
}, 30000);
afterEach(() => db.close());

it("creates one Link and two LinkItems, with a server-derived actor/count/sync time", async () => {
  const location = await saveLocation(clientFor(db), newLocationDraft("Orchard", "farm", "123 Farm Rd"));
  const event = { ...draft(), location_id: location.location_id };
  const saved = await saveLink(clientFor(db, EMPLOYEE_ID), event);
  expect(saved).toEqual({
    ...event, trace_type_id: null, child_item_ids: [BIN, BIN2].sort(), linked_by: EMPLOYEE_ID,
    child_count: 2, linked_at: "2026-11-01T18:15:00+00:00", synced_at: expect.any(String),
  });
  expect(new Date(saved.synced_at).getTime()).toBeGreaterThan(new Date(saved.linked_at).getTime());
  expect((await db.query("select linked_by, child_count from links")).rows)
    .toEqual([{ linked_by: EMPLOYEE_ID, child_count: 2 }]);
  expect((await db.query("select link_id, child_item_id from link_items order by child_item_id")).rows)
    .toEqual([BIN, BIN2].sort().map((id) => ({ link_id: saved.link_id, child_item_id: id })));
  expect(await fetchLink(clientFor(db), saved.link_id)).toEqual(saved);
});

it("allows a link without a location and keeps child membership unique in the schema", async () => {
  const saved = await saveLink(clientFor(db), draft([BIN]));
  expect(saved.location_id).toBeNull();
  await expect(db.query("insert into link_items (link_id, child_item_id) values ($1, $2)", [saved.link_id, BIN]))
    .rejects.toThrow(/duplicate key/);
});

it("retries a lost response without duplicating children or changing either timestamp", async () => {
  const event = draft();
  const saved = await saveLink(clientFor(db), event);
  expect(await saveLink(clientFor(db), { ...event, child_item_ids: [...event.child_item_ids].reverse() })).toEqual(saved);
  expect((await db.query("select count(*)::int as n from links")).rows).toEqual([{ n: 1 }]);
  expect((await db.query("select count(*)::int as n from link_items")).rows).toEqual([{ n: 2 }]);
  // A later form-builder edit must not stop a retry of an already-recorded event.
  await db.query("update item_types set child_type_id = null where id = $1", [FIELD_TYPE]);
  expect(await saveLink(clientFor(db), event)).toEqual(saved);
});

it.each([
  ["parent", { parent_item_id: TRUCK }],
  ["children", { child_item_ids: [BIN] }],
  ["details", { details: { note: "Changed" } }],
  ["time", { linked_at: "2026-11-02T18:15:00Z" }],
])("rejects a retry with changed %s and preserves the original event", async (_name, changed) => {
  const event = draft();
  const original = await saveLink(clientFor(db), event);
  await expect(saveLink(clientFor(db), { ...event, ...changed })).rejects.toThrow(/already used for different data/);
  expect(await fetchLink(clientFor(db), event.link_id)).toEqual(original);
});

it.each([
  ["empty children", [] as string[], /at least one child/],
  ["duplicate children", [BIN, BIN], /only once/],
  ["self link", [FIELD], /itself/],
  ["wrong child type", [TRUCK], /wrong type/],
])("rejects %s without leaving partial rows", async (_name, ids, message) => {
  await expect(saveLink(clientFor(db), draft(ids))).rejects.toThrow(message);
  expect((await db.query("select link_id from links")).rows).toEqual([]);
  expect((await db.query("select link_id from link_items")).rows).toEqual([]);
});

it("rejects a parent type without a child type", async () => {
  await expect(saveLink(clientFor(db), { ...draft([BIN2]), parent_item_id: BIN })).rejects.toThrow(/does not accept/);
});

it("rejects a cycle even when the configured item types allow a loop", async () => {
  await db.query("update item_types set child_type_id = $1 where id = $2", [FIELD_TYPE, BIN_TYPE]);
  await saveLink(clientFor(db), draft([BIN]));
  await expect(saveLink(clientFor(db), newLinkDraft({ parentItemId: BIN, childItemIds: [FIELD] })))
    .rejects.toThrow(/create a cycle/);
  expect((await db.query("select count(*)::int as n from links")).rows).toEqual([{ n: 1 }]);
});

it("rolls back the parent and earlier children if the final child insert fails", async () => {
  // Inject a database failure after the Link insert, during LinkItem insertion.
  await db.exec(`create function reject_test_child() returns trigger language plpgsql as $$
    begin if new.child_item_id = '${BIN2}'::uuid then raise exception 'Child storage failed'; end if;
    return new; end; $$;
    create trigger reject_test_child before insert on link_items for each row execute function reject_test_child();`);
  const event = draft();
  await expect(saveLink(clientFor(db), event)).rejects.toThrow("Child storage failed");
  expect((await db.query("select link_id from links")).rows).toEqual([]);
  expect((await db.query("select link_id from link_items")).rows).toEqual([]);
});

it("retrieves parent and child events once each, ordered by event time", async () => {
  const older = await saveLink(clientFor(db), draft([BIN]));
  const newer = await saveLink(clientFor(db), {
    ...draft([BIN]), parent_item_id: TRUCK, linked_at: "2026-11-02T09:00:00-08:00",
  });
  expect(await fetchItemLinks(clientFor(db), BIN)).toEqual([newer, older]);
  expect(await fetchItemLinks(clientFor(db), FIELD)).toEqual([older]);
  expect(await fetchItemLinks(clientFor(db), BIN2)).toEqual([]);
  expect(await fetchLink(clientFor(db), "99999999-0000-4000-8000-000000000001")).toBeNull();
});

it("reports the already linked truck and leaves the entire competing request unsaved", async () => {
  const original = { ...draft([BIN]), parent_item_id: TRUCK };
  const saved = await saveLink(clientFor(db, EMPLOYEE_ID), original);
  const competing = { ...draft([BIN, BIN2]), parent_item_id: TRUCK2 };
  const unchanged = structuredClone(competing);

  await expect(saveLink(clientFor(db), competing))
    .rejects.toThrow(`Bin ${BIN} is already linked to Truck ${TRUCK}.`);
  expect(competing).toEqual(unchanged);
  expect(await fetchLink(clientFor(db), saved.link_id)).toEqual(saved);
  expect(await fetchLink(clientFor(db), competing.link_id)).toBeNull();
  expect(await fetchItemLinks(clientFor(db), BIN2)).toEqual([]);
  expect((await db.query("select link_id, child_item_id from link_items")).rows)
    .toEqual([{ link_id: saved.link_id, child_item_id: BIN }]);
  expect(await saveLink(clientFor(db, EMPLOYEE_ID), original)).toEqual(saved);
});

it("applies the already linked rule by item type rather than a hardcoded Truck name", async () => {
  await db.query("update item_types set name = 'Carrier' where id = (select item_type_id from items where id = $1)", [TRUCK]);
  await saveLink(clientFor(db), { ...draft([BIN]), parent_item_id: TRUCK });
  await expect(saveLink(clientFor(db), { ...draft([BIN]), parent_item_id: TRUCK2 }))
    .rejects.toThrow(`Bin ${BIN} is already linked to Carrier ${TRUCK}.`);
});

it("permits another event for the same parent without changing earlier history", async () => {
  const first = await saveLink(clientFor(db), { ...draft([BIN]), parent_item_id: TRUCK });
  const second = await saveLink(clientFor(db, EMPLOYEE_ID), {
    ...draft([BIN]), parent_item_id: TRUCK, linked_at: "2026-11-02T18:15:00Z",
  });
  expect(await fetchItemLinks(clientFor(db), BIN)).toEqual([second, first]);
});

it("enforces all three foreign keys and the LinkItem link foreign key", async () => {
  const saved = await saveLink(clientFor(db), draft([BIN]));
  const missing = "99999999-0000-4000-8000-000000000001";
  for (const column of ["parent_item_id", "linked_by", "location_id"]) {
    await expect(db.query(`update links set ${column} = $1 where link_id = $2`, [missing, saved.link_id]))
      .rejects.toThrow(/foreign key/);
  }
  await expect(db.query("insert into link_items (link_id, child_item_id) values ($1, $2)", [missing, BIN]))
    .rejects.toThrow(/foreign key/);
  await expect(db.query("insert into link_items (link_id, child_item_id) values ($1, $2)", [saved.link_id, missing]))
    .rejects.toThrow(/foreign key/);
});

it("preserves linked items and users when a deletion would erase their provenance", async () => {
  await saveLink(clientFor(db), draft([BIN]));
  await expect(db.query("delete from items where id = $1", [FIELD])).rejects.toThrow(/foreign key/);
  await expect(db.query("delete from items where id = $1", [BIN])).rejects.toThrow(/foreign key/);
  await expect(db.query("delete from profiles where id = $1", [ADMIN_ID])).rejects.toThrow(/foreign key/);
});

it("enforces object details and nonzero counts at the schema boundary", async () => {
  const saved = await saveLink(clientFor(db), draft([BIN]));
  await expect(db.query("update links set child_count = 0 where link_id = $1", [saved.link_id]))
    .rejects.toThrow(/check constraint/);
  await expect(saveLink(clientFor(db), { ...draft([BIN]), details: [] as never })).rejects.toThrow(/check constraint/);
});
