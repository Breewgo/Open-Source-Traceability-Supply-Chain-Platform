import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { LinkDatabase, event, ids, quote, saveSql, until } from "./link-concurrency-db.mjs";

// These checks use distinct PostgreSQL backends, not multiplexed PGlite calls.
// A lock barrier proves the requests overlap before any is allowed to save.
const db = new LinkDatabase();
before(() => db.start(), { timeout: 60_000 });
after(() => db.stop(), { timeout: 15_000 });
beforeEach(() => db.reset());

const saved = (result) => {
  assert.equal(result.code, 0, result.stderr);
  return JSON.parse(result.stdout);
};
const get = async (id) => JSON.parse(await db.sql(`select public.get_link(${quote(id)});`));
const typedSql = (draft, type) => saveSql(draft).replace("public.create_link(", `public.create_trace_link(${quote(type)},`);
async function traceType() {
  const id = randomUUID();
  saved(await db.session(`select create_trace_type(${quote(id)}, ${quote(`Shipping ${id}`)}, ${quote(ids.truckType)});`,
    { user: ids.admin }).done);
  return id;
}

test("24 concurrent users retain their own inputs without mixing events", { timeout: 40_000 }, async () => {
  const requests = Array.from({ length: 24 }, (_, index) => ({
    user: randomUUID(),
    draft: { ...event(index % 2 ? ids.truck : ids.truck2, [randomUUID(), randomUUID()],
      { input: `user ${index}`, weight: index + 100 }),
      linked_at: new Date(Date.UTC(2026, 10, 1, 0, index)).toISOString() },
  }));
  await db.sql(`insert into auth.users (id, email) values ${requests.map(({ user }, i) =>
    `(${quote(user)}, 'concurrency-${i}@test.invalid')`).join(",")};
    insert into profiles (id, company_id, role) values ${requests.map(({ user }) =>
    `(${quote(user)}, ${quote(ids.company)}, 'employee')`).join(",")};
    insert into items (id, company_id, item_type_id, created_by) values ${requests.flatMap(({ user, draft }) =>
    draft.child_item_ids.map((child) => `(${quote(child)}, ${quote(ids.company)}, ${quote(ids.binType)}, ${quote(user)})`)).join(",")};`);
  const results = await db.barrier(ids.company, async (release) => {
    const jobs = requests.map(({ draft, user }) => db.session(saveSql(draft), { user }));
    await db.blocked(jobs);
    await release();
    return Promise.all(jobs.map((job) => job.done));
  });
  for (const [index, result] of results.entries()) {
    const record = saved(result);
    const request = requests[index];
    assert.equal(record.link_id, request.draft.link_id);
    assert.equal(record.parent_item_id, request.draft.parent_item_id);
    assert.equal(record.linked_by, request.user);
    assert.deepEqual(record.child_item_ids, [...request.draft.child_item_ids].sort());
    assert.deepEqual(record.details, request.draft.details);
    assert.equal(Date.parse(record.linked_at), Date.parse(request.draft.linked_at));
    assert.equal(record.child_count, 2);
    assert.deepEqual(await get(record.link_id), record);
  }
  assert.equal(await db.sql("select count(*) from links;"), "24");
  assert.equal(await db.sql("select count(*) from link_items;"), "48");
});

test("simultaneous retries of the same event return exactly one saved event", { timeout: 30_000 }, async () => {
  const draft = event();
  const results = await db.barrier(ids.company, async (release) => {
    const jobs = Array.from({ length: 8 }, () => db.session(saveSql(draft), { user: ids.employee }));
    await db.blocked(jobs);
    await release();
    return Promise.all(jobs.map((job) => job.done));
  });
  const first = saved(results[0]);
  for (const result of results) assert.deepEqual(saved(result), first);
  assert.equal(await db.sql("select count(*) from links;"), "1");
  assert.equal(await db.sql("select count(*) from link_items;"), "1");
});

test("competing trucks produce one winner and an already linked error without partial writes", { timeout: 30_000 }, async () => {
  const drafts = [event(ids.truck, [ids.bin], { owner: "Alice" }),
    event(ids.truck2, [ids.bin, ids.bin2], { owner: "Bob" })];
  const original = structuredClone(drafts);
  const users = [ids.admin, ids.employee];
  const results = await db.barrier(ids.company, async (release) => {
    const jobs = drafts.map((draft, i) => db.session(saveSql(draft), { user: users[i] }));
    await db.blocked(jobs);
    await release();
    return Promise.all(jobs.map((job) => job.done));
  });
  assert.equal(results.filter((result) => result.code === 0).length, 1);
  assert.equal(results.filter((result) => result.code !== 0).length, 1);
  const winner = results.findIndex((result) => result.code === 0);
  const loser = 1 - winner;
  const record = saved(results[winner]);
  assert.ok(results[loser].stderr.includes(`Bin ${ids.bin} is already linked to Truck ${drafts[winner].parent_item_id}.`));
  assert.deepEqual(drafts, original);
  assert.equal(record.linked_by, users[winner]);
  assert.deepEqual(record.details, drafts[winner].details);
  assert.deepEqual(record.child_item_ids, [...drafts[winner].child_item_ids].sort());
  assert.deepEqual(await get(record.link_id), record);
  assert.equal(await db.sql(`select count(*) from links where link_id = ${quote(drafts[loser].link_id)};`), "0");
  assert.equal(await db.sql(`select count(*) from link_items where link_id = ${quote(drafts[loser].link_id)};`), "0");
  assert.deepEqual(saved(await db.session(saveSql(drafts[winner]), { user: users[winner] }).done), record);
});

test("conflicting payloads sharing an event id cannot overwrite the winning input", { timeout: 30_000 }, async () => {
  const first = event(ids.truck, [ids.bin], { value: "first input" });
  const drafts = [first, { ...first, child_item_ids: [ids.bin2], details: { value: "second input" } }];
  const results = await db.barrier(ids.company, async (release) => {
    const jobs = drafts.map((draft) => db.session(saveSql(draft), { user: ids.employee }));
    await db.blocked(jobs);
    await release();
    return Promise.all(jobs.map((job) => job.done));
  });
  assert.equal(results.filter((result) => result.code === 0).length, 1);
  const winner = results.findIndex((result) => result.code === 0);
  assert.ok(results[1 - winner].stderr.includes("already used for different data"));
  const record = await get(first.link_id);
  assert.deepEqual(record.details, drafts[winner].details);
  assert.deepEqual(record.child_item_ids, drafts[winner].child_item_ids);
  assert.equal(await db.sql("select count(*) from links;"), "1");
});

test("concurrent inverse links cannot jointly introduce a cycle", { timeout: 30_000 }, async () => {
  await db.sql(`update item_types set child_type_id = ${quote(ids.fieldType)} where id = ${quote(ids.binType)};`);
  const drafts = [event(ids.field, [ids.bin]), event(ids.bin, [ids.field])];
  const results = await db.barrier(ids.company, async (release) => {
    const jobs = drafts.map((draft) => db.session(saveSql(draft), { user: ids.employee }));
    await db.blocked(jobs);
    await release();
    return Promise.all(jobs.map((job) => job.done));
  });
  assert.equal(results.filter((result) => result.code === 0).length, 1);
  const rejected = results.find((result) => result.code !== 0);
  assert.ok(rejected.stderr.includes("create a cycle"));
  assert.equal(await db.sql("select count(*) from links;"), "1");
  assert.equal(await db.sql("select count(*) from link_items;"), "1");
});

test("a blocked company does not block another company's submission", { timeout: 30_000 }, async () => {
  await db.barrier(ids.company, async (release) => {
    const waiting = db.session(saveSql(event()), { user: ids.employee });
    await db.blocked([waiting]);
    const other = event(ids.otherParent, [ids.otherChild], { company: "other" });
    const record = saved(await db.session(saveSql(other), { user: ids.otherUser }).done);
    assert.equal(record.linked_by, ids.otherUser);
    assert.equal(record.parent_item_id, ids.otherParent);
    assert.equal(waiting.result.exited, false);
    await release();
    saved(await waiting.done);
  });
  assert.equal(await db.sql("select count(*) from links;"), "2");
});

test("typed instances preserve the concurrent truck-assignment rule and retry identity", { timeout: 30_000 }, async () => {
  const type = await traceType();
  const drafts = [event(ids.truck), event(ids.truck2)];
  const results = await db.barrier(ids.company, async (release) => {
    const jobs = drafts.map((draft) => db.session(typedSql(draft, type), { user: ids.employee }));
    await db.blocked(jobs);
    await release();
    return Promise.all(jobs.map((job) => job.done));
  });
  assert.equal(results.filter((result) => result.code === 0).length, 1);
  const winner = results.findIndex((result) => result.code === 0);
  assert.ok(results[1 - winner].stderr.includes("is already linked to Truck"));
  const record = saved(results[winner]);
  assert.equal(record.trace_type_id, type);
  assert.deepEqual(saved(await db.session(typedSql(drafts[winner], type), { user: ids.employee }).done), record);
  assert.equal(await db.sql("select count(*) from links;"), "1");
});

test("removing a trace while its first instance saves cannot orphan or erase history", { timeout: 30_000 }, async () => {
  const type = await traceType();
  const draft = event();
  const results = await db.barrier(ids.company, async (release) => {
    const jobs = [db.session(typedSql(draft, type), { user: ids.employee }),
      db.session(`select remove_trace_type(${quote(type)});`, { user: ids.admin })];
    await db.blocked(jobs);
    await release();
    return Promise.all(jobs.map((job) => job.done));
  });
  assert.equal(results.filter((result) => result.code === 0).length, 1);
  if (results[0].code === 0) {
    assert.equal(saved(results[0]).trace_type_id, type);
    assert.ok(results[1].stderr.includes("has instances and cannot be removed"));
    assert.equal(await db.sql(`select count(*) from trace_types where id = ${quote(type)};`), "1");
  } else {
    assert.ok(results[0].stderr.includes("not available to your company"));
    assert.equal(await db.sql(`select count(*) from trace_types where id = ${quote(type)};`), "0");
    assert.equal(await db.sql("select count(*) from links;"), "0");
  }
});

test("an offline retry waiting for a trace deletion cannot recreate the instance", { timeout: 30_000 }, async () => {
  const type = await traceType();
  const draft = event();
  const syncSql = saveSql(draft).replace("public.create_link(",
    `public.sync_trace_link(${quote(ids.employee)}, ${quote(ids.company)}, ${quote(type)},`);
  saved(await db.session(syncSql, { user: ids.employee }).done);

  const deletion = db.session(`select delete_trace_instance(${quote(draft.link_id)}); select 'delete-ready';`,
    { user: ids.admin, open: true });
  try {
    await until(() => {
      assert.equal(deletion.result.exited, false, deletion.result.stderr);
      return deletion.result.stdout.includes("delete-ready");
    }, "the deletion to execute before committing");
    const retry = db.session(syncSql, { user: ids.employee });
    await db.blocked([retry]);
    deletion.child.stdin.end("commit;\n");
    const removed = await deletion.done;
    assert.equal(removed.code, 0, removed.stderr);
    const replay = await retry.done;
    assert.notEqual(replay.code, 0, replay.stdout);
    assert.match(replay.stderr, /trace instance was deleted/);
    assert.equal(await db.sql(`select count(*) from links where link_id = ${quote(draft.link_id)};`), "0");
    assert.equal(await db.sql(`select count(*) from link_items where link_id = ${quote(draft.link_id)};`), "0");
  } finally {
    if (!deletion.child.stdin.writableEnded) deletion.child.stdin.end("rollback;\n");
    await deletion.done;
  }
});
