import type { PGlite } from "@electric-sql/pglite";
import { fetchItemLinks, fetchLink, saveLink } from "@/lib/links";
import { newId } from "@/lib/uuid";
import { BIN, BIN2, FIELD, FIELD_TYPE, OTHER_USER, clientFor, createLinkDb, draft } from "../helpers/linkFixtures";
import { ADMIN_ID, COMPANY_ID, EMPLOYEE_ID, as } from "../helpers/pgdb";
import { pgliteRest } from "../helpers/pgliteRest";

let db: PGlite;
let typeId: string;
const admin = () => pgliteRest(db, ADMIN_ID);
const employee = () => clientFor(db, EMPLOYEE_ID);
const remove = (id: string, user: string | null = ADMIN_ID) =>
  pgliteRest(db, user).rpc("delete_trace_instance", { p_link_id: id });
const typeRemoval = () => admin().rpc("remove_trace_type", { p_id: typeId });
const trace = () => ({ ...draft(), trace_type_id: typeId });

beforeEach(async () => {
  db = await createLinkDb();
  typeId = newId();
  const { error } = await admin().rpc("create_trace_type", { p_id: typeId, p_name: "Harvest", p_parent_type_id: FIELD_TYPE });
  expect(error).toBeNull();
}, 30_000);
afterEach(() => db.close());

it("removes the selected trace relationships and lets admins remove the type after its last instance", async () => {
  const first = await saveLink(employee(), trace());
  const last = await saveLink(employee(), trace());
  expect((await remove(first.link_id)).error).toBeNull();
  expect(await fetchItemLinks(employee(), BIN)).toEqual([last]);
  expect(await fetchLink(employee(), first.link_id)).toBeNull();
  expect((await admin().rpc("list_trace_data")).data).toEqual([expect.objectContaining({ link_id: last.link_id })]);
  expect((await admin().rpc("list_trace_types")).data).toEqual([expect.objectContaining({ instance_count: 1 })]);
  expect((await typeRemoval()).error).toMatchObject({ code: "23503" });

  expect((await remove(last.link_id)).error).toBeNull();
  expect((await admin().rpc("list_trace_types")).data).toEqual([expect.objectContaining({ instance_count: 0 })]);
  expect((await typeRemoval()).error).toBeNull();
  expect((await db.query("select * from link_items")).rows).toEqual([]);
  expect((await db.query("select id from items where id = any($1::uuid[]) order by id", [[FIELD, BIN, BIN2]])).rows)
    .toEqual([FIELD, BIN, BIN2].sort().map((id) => ({ id })));
});

it("restricts deletion and access to reserved IDs to the database's checked operations", async () => {
  const saved = await saveLink(employee(), trace());
  for (const user of [EMPLOYEE_ID, OTHER_USER]) {
    expect((await remove(saved.link_id, user)).error).toMatchObject({ code: "42501" });
  }
  expect((await remove(saved.link_id, null)).error?.message).toMatch(/permission denied for function/);
  for (const user of [EMPLOYEE_ID, ADMIN_ID]) {
    await expect(as(db, user, (tx) => tx.query("select * from deleted_trace_instances"))).rejects.toThrow(/permission denied/);
    await expect(as(db, user, (tx) => tx.query("delete from links where link_id = $1", [saved.link_id])))
      .rejects.toThrow(/permission denied/);
  }
  await db.query("update profiles set removed_at = now() where id = $1", [ADMIN_ID]);
  expect((await remove(saved.link_id)).error).toMatchObject({ code: "42501" });
  expect(await fetchLink(employee(), saved.link_id)).toEqual(saved);
});

it("allows deletion retries but prevents offline and uncategorized writes from restoring a deleted ID", async () => {
  const event = trace();
  const scope = { userId: EMPLOYEE_ID, companyId: COMPANY_ID };
  await saveLink(employee(), event, scope);
  expect((await remove(event.link_id)).error).toBeNull();
  expect((await remove(event.link_id, OTHER_USER)).error).toMatchObject({ code: "42501" });
  expect((await remove(newId())).error).toMatchObject({ code: "42501" });
  await expect(saveLink(employee(), event, scope)).rejects.toMatchObject({
    code: "23505", message: "This trace instance was deleted and cannot be submitted again.",
  });
  expect((await typeRemoval()).error).toBeNull();
  expect((await remove(event.link_id)).error).toBeNull();
  await expect(saveLink(employee(), { ...event, trace_type_id: null })).rejects.toMatchObject({ code: "23505" });
  expect(await fetchLink(employee(), event.link_id)).toBeNull();

  const uncategorized = await saveLink(employee(), draft());
  expect((await remove(uncategorized.link_id)).error).toBeNull();
  expect(await fetchItemLinks(employee(), FIELD)).toEqual([]);
});

it("keeps the instance and its child links when reserving the deleted ID fails", async () => {
  const saved = await saveLink(employee(), trace());
  await db.exec(`create function reject_reserved_id() returns trigger language plpgsql as $$
    begin raise exception 'Could not reserve deleted ID'; end; $$;
    create trigger reject_reserved_id before insert on deleted_trace_instances
    for each row execute function reject_reserved_id();`);
  expect((await remove(saved.link_id)).error?.message).toBe("Could not reserve deleted ID");
  expect(await fetchLink(employee(), saved.link_id)).toEqual(saved);
  expect(await fetchItemLinks(employee(), BIN2)).toEqual([saved]);
});
