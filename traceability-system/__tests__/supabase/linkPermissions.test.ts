import type { PGlite } from "@electric-sql/pglite";
import { fetchItemLinks, fetchLink, listLocations, newLocationDraft, saveLink, saveLocation } from "@/lib/links";
import { ADMIN_ID, EMPLOYEE_ID, as } from "../helpers/pgdb";
import { BIN, FIELD, OTHER_ITEM, OTHER_USER, clientFor, createLinkDb, draft } from "../helpers/linkFixtures";

let db: PGlite;
beforeEach(async () => { db = await createLinkDb(); }, 30000);
afterEach(() => db.close());

it("lets active employees and admins create links, always in their own name", async () => {
  for (const user of [EMPLOYEE_ID, ADMIN_ID]) {
    const saved = await saveLink(clientFor(db, user), draft([BIN]));
    expect(saved.linked_by).toBe(user);
    for (const coworker of [EMPLOYEE_ID, ADMIN_ID]) {
      expect(await fetchLink(clientFor(db, coworker), saved.link_id)).toEqual(saved);
      expect((await as(db, coworker, (tx) => tx.query("select child_item_id from link_items where link_id = $1", [saved.link_id]))).rows)
        .toEqual([{ child_item_id: BIN }]);
    }
  }
});

it("hides another company's links, child memberships and unlinked locations", async () => {
  const event = await saveLink(clientFor(db), draft([BIN]));
  await saveLocation(clientFor(db), newLocationDraft("Private orchard"));
  const other = clientFor(db, OTHER_USER);
  expect(await fetchLink(other, event.link_id)).toBeNull();
  expect(await fetchItemLinks(other, FIELD)).toEqual([]);
  expect(await fetchItemLinks(other, BIN)).toEqual([]);
  expect(await listLocations(other)).toEqual([]);
  for (const table of ["links", "link_items", "locations"]) {
    expect((await as(db, OTHER_USER, (tx) => tx.query(`select * from ${table}`))).rows).toEqual([]);
  }
});

it("denies anonymous table reads and function calls", async () => {
  const event = await saveLink(clientFor(db), draft([BIN]));
  const anon = clientFor(db, null);
  for (const read of [() => fetchLink(anon, event.link_id), () => fetchItemLinks(anon, FIELD), () => listLocations(anon)]) {
    await expect(read()).rejects.toThrow(/permission denied/);
  }
  await expect(saveLink(anon, draft([BIN]))).rejects.toThrow(/permission denied/);
  await expect(saveLocation(anon, newLocationDraft("Blocked"))).rejects.toThrow(/permission denied/);
});

it("denies access to removed employees, even while their authentication session remains valid", async () => {
  const own = clientFor(db, EMPLOYEE_ID);
  const event = await saveLink(own, draft([BIN]));
  await db.query("update profiles set removed_at = now() where id = $1", [EMPLOYEE_ID]);
  expect(await fetchLink(own, event.link_id)).toBeNull();
  expect(await fetchItemLinks(own, FIELD)).toEqual([]);
  expect(await listLocations(own)).toEqual([]);
  await expect(saveLink(own, draft([BIN]))).rejects.toThrow(/active company account/);
  await expect(saveLocation(own, newLocationDraft("Blocked"))).rejects.toThrow(/active company account/);
});

it("rejects foreign and nonexistent parent/child references without saving partial events", async () => {
  const missing = "99999999-0000-4000-8000-000000000001";
  for (const parent_item_id of [OTHER_ITEM, missing]) {
    await expect(saveLink(clientFor(db), { ...draft([BIN]), parent_item_id })).rejects.toThrow(/parent item is not available/);
  }
  for (const child of [OTHER_ITEM, missing]) {
    await expect(saveLink(clientFor(db), draft([BIN, child]))).rejects.toThrow(/child items must belong/);
  }
  expect((await db.query("select * from links")).rows).toEqual([]);
  expect((await db.query("select * from link_items")).rows).toEqual([]);
});

it("rejects another company's location and an unknown location", async () => {
  const foreign = await saveLocation(clientFor(db, OTHER_USER), newLocationDraft("Other farm"));
  for (const location_id of [foreign.location_id, "99999999-0000-4000-8000-000000000001"]) {
    await expect(saveLink(clientFor(db), { ...draft([BIN]), location_id })).rejects.toThrow(/location is not available/);
  }
  expect((await db.query("select * from links")).rows).toEqual([]);
});

it("won't let another user claim an existing event id, even in the same company", async () => {
  const event = draft([BIN]);
  const saved = await saveLink(clientFor(db, EMPLOYEE_ID), event);
  for (const user of [ADMIN_ID, OTHER_USER]) {
    await expect(saveLink(clientFor(db, user), event)).rejects.toThrow(/not available to your account/);
  }
  expect(await fetchLink(clientFor(db), event.link_id)).toEqual(saved);
});

it("prevents direct writes that bypass actor, count, membership or sync-time checks", async () => {
  const event = await saveLink(clientFor(db), draft([BIN]));
  for (const user of [EMPLOYEE_ID, ADMIN_ID]) {
    for (const sql of [
      "insert into links (link_id) values ($1)",
      "update links set linked_by = null, child_count = 999, synced_at = now() where link_id = $1",
      "delete from links where link_id = $1",
      "insert into link_items (link_id, child_item_id) values ($1, $1)",
      "update link_items set child_item_id = $1 where link_id = $1",
      "delete from link_items where link_id = $1",
    ]) {
      await expect(as(db, user, (tx) => tx.query(sql, [event.link_id]))).rejects.toThrow(/permission denied/);
    }
  }
  expect(await fetchLink(clientFor(db), event.link_id)).toEqual(event);
});

it("keeps private linking details out of the anonymous consumer response", async () => {
  await saveLink(clientFor(db), { ...draft([BIN]), details: { secret: "Private production detail" } });
  const result = await as(db, null, (tx) => tx.query("select trace_item($1) as trace", [BIN]));
  expect(JSON.stringify(result.rows)).not.toContain("Private production detail");
  expect(JSON.stringify(result.rows)).not.toContain(ADMIN_ID);
});
