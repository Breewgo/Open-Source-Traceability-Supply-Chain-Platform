import type { PGlite } from "@electric-sql/pglite";
import { listLocations, newLocationDraft, saveLink, saveLocation } from "@/lib/links";
import { ADMIN_ID, COMPANY_ID, EMPLOYEE_ID, as } from "../helpers/pgdb";
import { OTHER_USER, clientFor, createLinkDb, draft } from "../helpers/linkFixtures";

let db: PGlite;
beforeEach(async () => { db = await createLinkDb(); }, 30000);
afterEach(() => db.close());

it("registers the ERD location fields and derives company ownership on the server", async () => {
  const location = newLocationDraft("  Orchard A  ", "farm", "123 Farm Rd");
  const saved = await saveLocation(clientFor(db, EMPLOYEE_ID), location);
  expect(saved).toEqual({ ...location, name: "Orchard A" });
  expect((await db.query("select * from locations")).rows).toEqual([{ ...saved, company_id: COMPANY_ID }]);
  expect(await listLocations(clientFor(db))).toEqual([saved]);
  expect(await listLocations(clientFor(db, EMPLOYEE_ID))).toEqual([saved]);
});

it("allows optional type/address and lists locations before any items are linked", async () => {
  const z = await saveLocation(clientFor(db), newLocationDraft("Z warehouse"));
  const a = await saveLocation(clientFor(db), newLocationDraft("A orchard"));
  expect(a.location_type).toBeNull();
  expect(a.address).toBeNull();
  expect(await listLocations(clientFor(db))).toEqual([a, z]);
});

it("retries the same location id safely, but rejects changed data", async () => {
  const location = newLocationDraft("Orchard", "farm", "123 Farm Rd");
  expect(await saveLocation(clientFor(db), location)).toEqual(location);
  expect(await saveLocation(clientFor(db, EMPLOYEE_ID), location)).toEqual(location);
  for (const changed of [{ name: "Another orchard" }, { location_type: null }, { address: "456 Farm Rd" }]) {
    await expect(saveLocation(clientFor(db), { ...location, ...changed })).rejects.toThrow(/already used for different data/);
  }
  expect(await listLocations(clientFor(db))).toEqual([location]);
});

it("rejects another company's location id instead of adopting it", async () => {
  const location = newLocationDraft("Other orchard");
  await saveLocation(clientFor(db, OTHER_USER), location);
  await expect(saveLocation(clientFor(db), location)).rejects.toThrow(/not available to your company/);
  expect(await listLocations(clientFor(db))).toEqual([]);
});

it.each(["", "   "])("rejects a blank name: %j", async (name) => {
  await expect(saveLocation(clientFor(db), newLocationDraft(name))).rejects.toThrow(/check constraint/);
  expect(await listLocations(clientFor(db))).toEqual([]);
});

it.each([
  ["name", 128], ["location_type", 32], ["address", 255],
] as const)("enforces the ERD varchar limit for %s", async (key, limit) => {
  const location = { ...newLocationDraft("Orchard"), [key]: "x".repeat(limit) };
  expect(await saveLocation(clientFor(db), location)).toEqual(location);
  await expect(saveLocation(clientFor(db), { ...newLocationDraft("Orchard"), [key]: "x".repeat(limit + 1) }))
    .rejects.toThrow(/value too long/);
});

it("enforces the nullable location foreign key and protects a referenced location", async () => {
  const location = await saveLocation(clientFor(db), newLocationDraft("Orchard"));
  const event = { ...draft(), location_id: location.location_id };
  await saveLink(clientFor(db), event);
  await expect(db.query("delete from locations where location_id = $1", [location.location_id])).rejects.toThrow(/foreign key/);
});

it("prevents direct location writes and ownership changes by employees or admins", async () => {
  const location = await saveLocation(clientFor(db), newLocationDraft("Orchard"));
  for (const user of [EMPLOYEE_ID, ADMIN_ID]) {
    for (const sql of [
      "insert into locations (location_id) values ($1)",
      "update locations set company_id = null where location_id = $1",
      "delete from locations where location_id = $1",
    ]) {
      await expect(as(db, user, (tx) => tx.query(sql, [location.location_id]))).rejects.toThrow(/permission denied/);
    }
  }
  expect(await listLocations(clientFor(db))).toEqual([location]);
});
