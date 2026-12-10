import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { fetchItemLinks, fetchLink, newLinkDraft, newLocationDraft, saveLink, saveLocation, type ItemLink } from "@/lib/links";
import { updateTraceInstance } from "@/lib/traceData";
import { newId } from "@/lib/uuid";
import {
  BIN, BIN2, BIN_TYPE, FIELD, FIELD_TYPE, OTHER_ITEM, OTHER_USER, TRUCK, clientFor, createLinkDb, draft,
} from "../helpers/linkFixtures";
import { ADMIN_ID, COMPANY_ID, EMPLOYEE_ID, as } from "../helpers/pgdb";
import { pgliteRest } from "../helpers/pgliteRest";

let db: PGlite;
const admin = () => clientFor(db);
const employee = () => clientFor(db, EMPLOYEE_ID);
const FIELD2 = "ffffffff-0000-4000-8000-000000000002";
const scope = { userId: EMPLOYEE_ID, companyId: COMPANY_ID };

beforeEach(async () => { db = await createLinkDb(); }, 30_000);
afterEach(() => db.close());

async function addField() {
  await db.query("insert into items (id, company_id, item_type_id, created_by) values ($1, $2, $3, $4)",
    [FIELD2, COMPANY_ID, FIELD_TYPE, ADMIN_ID]);
}

function editArgs(record: ItemLink, changes: Partial<ItemLink> = {}) {
  const { parent_item_id, child_item_ids, location_id, details } = { ...record, ...changes };
  return {
    p_link_id: record.link_id,
    p_expected: { parent_item_id: record.parent_item_id, child_item_ids: record.child_item_ids,
      location_id: record.location_id, details: record.details },
    p_parent_item_id: parent_item_id, p_child_item_ids: child_item_ids, p_location_id: location_id, p_details: details,
  };
}

const edit = (record: ItemLink, changes: Partial<ItemLink>, user: string | null = ADMIN_ID) =>
  pgliteRest(db, user).rpc("update_trace_instance", editArgs(record, changes));

it("updates a typed trace in place and still acknowledges the employee's original submission after multiple edits", async () => {
  await addField();
  const typeId = newId();
  expect((await pgliteRest(db, ADMIN_ID).rpc("create_trace_type", {
    p_id: typeId, p_name: "Harvest", p_parent_type_id: FIELD_TYPE,
  })).error).toBeNull();
  const location = await saveLocation(admin(), newLocationDraft("Packing area"));
  const submitted = { ...draft([BIN]), trace_type_id: typeId };
  const original = await saveLink(employee(), submitted, scope);

  // Moving a trace keeps its own child assignment available to the replacement parent.
  const moved = { ...original, parent_item_id: FIELD2, location_id: location.location_id,
    details: { ...original.details, note: "Corrected location" } };
  await updateTraceInstance(admin(), original, moved);
  expect(await fetchLink(admin(), original.link_id)).toEqual(moved);
  const final = { ...moved, child_item_ids: [BIN2] };
  await updateTraceInstance(admin(), moved, final);
  expect(await fetchItemLinks(employee(), BIN)).toEqual([]);
  expect(await fetchItemLinks(employee(), BIN2)).toEqual([final]);
  expect(await fetchItemLinks(employee(), FIELD)).toEqual([]);

  await expect(saveLink(employee(), submitted, scope)).resolves.toEqual(final);
  await expect(saveLink(employee(), { ...submitted, child_item_ids: [BIN2] }, scope)).rejects.toMatchObject({ code: "23505" });
  expect((await pgliteRest(db, ADMIN_ID).rpc("list_trace_data")).data).toEqual([
    expect.objectContaining({ link_id: original.link_id, parent_item_id: FIELD2, child_item_ids: [BIN2], details: final.details }),
  ]);
  const schema = readFileSync("supabase/schema.sql", "utf8");
  const migration = schema.slice(schema.indexOf("begin;", schema.indexOf("-- Trace Instance Editing.")),
    schema.indexOf("-- Account invites (Sprint 2, #5)."));
  await db.exec(migration);
  expect(await saveLink(employee(), submitted, scope)).toEqual(final);
});

it("rejects unauthorized editors and stale changes while allowing a retry of the same edit", async () => {
  const original = await saveLink(employee(), draft([BIN]));
  const changes = { details: { ...original.details, note: "First correction" } };
  for (const user of [EMPLOYEE_ID, OTHER_USER]) {
    expect((await edit(original, changes, user)).error).toMatchObject({ code: "42501" });
  }
  expect((await edit(original, changes, null)).error?.message).toMatch(/permission denied for function/);
  await expect(as(db, ADMIN_ID, (tx) => tx.query("update links set details = '{}'::jsonb where link_id = $1", [original.link_id])))
    .rejects.toThrow(/permission denied/);
  expect(await fetchLink(employee(), original.link_id)).toEqual(original);
  expect((await edit(original, changes)).error).toBeNull();
  expect((await edit(original, changes)).error).toBeNull();
  expect((await edit(original, { child_item_ids: [BIN2] })).error).toMatchObject({ code: "40001" });
  expect(await fetchLink(employee(), original.link_id)).toEqual({ ...original, ...changes });
});

it("validates replacement parents, linked items, locations, and notes before updating", async () => {
  await addField();
  const original = await saveLink(employee(), draft([BIN]));
  await saveLink(employee(), { ...draft([BIN2]), parent_item_id: FIELD2 });
  const invalid: [Partial<ItemLink>, string][] = [
    [{ parent_item_id: TRUCK }, "22023"],
    [{ parent_item_id: OTHER_ITEM }, "42501"],
    [{ child_item_ids: [OTHER_ITEM] }, "42501"],
    [{ child_item_ids: [TRUCK] }, "22023"],
    [{ child_item_ids: [] }, "22023"],
    [{ child_item_ids: [BIN, BIN] }, "22023"],
    [{ child_item_ids: [BIN2] }, "23505"],
    [{ location_id: newId() }, "42501"],
    [{ details: { note: "Changed", weight: 1 } }, "22023"],
    [{ details: { ...original.details, _trace_original_submission: {} } }, "22023"],
  ];
  for (const [changes, code] of invalid) {
    expect((await edit(original, changes)).error).toMatchObject({ code });
  }
  expect(await fetchLink(employee(), original.link_id)).toEqual(original);
  await expect(saveLink(employee(), { ...draft(), details: { _trace_original_submission: {} } }))
    .rejects.toMatchObject({ code: "22023" });
});

it("rejects a cycle introduced by editing a trace", async () => {
  await db.query("update item_types set child_type_id = $1 where id = $2", [FIELD_TYPE, BIN_TYPE]);
  const original = await saveLink(employee(), draft([BIN]));
  await saveLink(employee(), newLinkDraft({ parentItemId: BIN2, childItemIds: [FIELD] }));
  expect((await edit(original, { child_item_ids: [BIN2] })).error?.message).toMatch(/create a cycle/);
  expect(await fetchLink(employee(), original.link_id)).toEqual(original);
});

it("rolls back removed memberships if saving a replacement fails mid-edit", async () => {
  const original = await saveLink(employee(), draft([BIN]));
  await db.exec(`create function reject_replacement() returns trigger language plpgsql as $$
    begin raise exception 'Replacement failed'; end; $$;
    create trigger reject_replacement before insert on link_items
    for each row execute function reject_replacement();`);
  expect((await edit(original, { child_item_ids: [BIN2] })).error?.message).toBe("Replacement failed");
  expect(await fetchLink(employee(), original.link_id)).toEqual(original);
  expect(await fetchItemLinks(employee(), BIN2)).toEqual([]);
});
