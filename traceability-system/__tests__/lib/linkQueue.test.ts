/** @jest-environment jsdom */
import "../helpers/jsdomGlobals";
import "fake-indexeddb/auto";
import { addTrace, changeTrace, clearTraces, getTrace } from "../../lib/database.js";
import { linkQueueFor } from "@/lib/linkQueue";
import { newTraceScanDraft, readTraceScanDraft, saveTraceScanDraft, updateBatchItems } from "@/lib/traceScanDrafts";
import { batchDraft, scanned, scope } from "../helpers/traceScanFixtures";
import { harvest } from "../helpers/traceFixtures";

beforeEach(() => clearTraces());
afterEach(() => jest.restoreAllMocks());
const queue = () => linkQueueFor(scope.userId, scope.companyId);

it("atomically queues every child and clears only the submitted draft", async () => {
  const batch = batchDraft();
  batch.children.push(scanned("second-child"));
  batch.link.child_item_ids.push("second-child");
  await saveTraceScanDraft(batch);
  const saved = await queue().enqueue(batch);
  expect(saved.batch).toEqual(batch);
  expect(await readTraceScanDraft(scope, harvest.id)).toBeNull();
  expect(await queue().list()).toEqual([saved]);
  await queue().recordFailure(saved.id, "Lost response", false);
  expect(await queue().enqueue(batch)).toMatchObject({ id: saved.id, attempts: 1 });
});

it("does not overwrite already queued inputs or erase a newer draft", async () => {
  const batch = batchDraft();
  await saveTraceScanDraft(batch);
  await queue().enqueue(batch);
  const newer = batchDraft();
  await saveTraceScanDraft(newer);
  const changed = { ...batch, link: { ...batch.link, details: { note: "different inputs" } } };
  await expect(queue().enqueue(changed)).rejects.toThrow("already queued with different inputs");
  expect(await readTraceScanDraft(scope, harvest.id)).toEqual(newer);
  expect((await queue().list())[0].batch).toEqual(batch);
});

it("rejects stale submissions and stale editor identities across windows", async () => {
  const old = batchDraft();
  const current = batchDraft();
  await saveTraceScanDraft(current);
  await expect(saveTraceScanDraft(old)).rejects.toThrow("changed in another window");
  await expect(queue().enqueue(old)).rejects.toThrow("changed in another window");
  expect(await queue().list()).toEqual([]);
  expect(await readTraceScanDraft(scope, harvest.id)).toEqual(current);
});

it("preserves the draft and leaves no queued children if the device transaction aborts", async () => {
  const batch = batchDraft();
  await saveTraceScanDraft(batch);
  const original = IDBObjectStore.prototype.add;
  const failure = jest.spyOn(IDBObjectStore.prototype, "add").mockImplementation(function (this: IDBObjectStore, value, key) {
    const request = original.call(this, value, key);
    queueMicrotask(() => this.transaction.abort());
    return request;
  });
  await expect(queue().enqueue(batch)).rejects.toThrow();
  failure.mockRestore();
  expect(await queue().list()).toEqual([]);
  expect(await readTraceScanDraft(scope, harvest.id)).toEqual(batch);
});

it("isolates both users and companies, including mutation by a known foreign id", async () => {
  const batch = batchDraft();
  await saveTraceScanDraft(batch);
  const saved = await queue().enqueue(batch);
  for (const other of [linkQueueFor("other", scope.companyId), linkQueueFor(scope.userId, "other")]) {
    expect(await other.list()).toEqual([]);
    await expect(other.enqueue(batch)).rejects.toThrow("another account");
    await expect(other.remove(saved.id)).rejects.toThrow("not available");
    await expect(other.retry(saved.id)).rejects.toThrow("not available");
  }
  expect(await readTraceScanDraft({ ...scope, companyId: "other" }, harvest.id)).toBeNull();
});

it("records failures atomically, explicitly retries blocked batches, and removes acknowledged batches", async () => {
  const batch = batchDraft();
  await saveTraceScanDraft(batch);
  const saved = await queue().enqueue(batch);
  await Promise.all([queue().recordFailure(saved.id, "Truck A", true), queue().recordFailure(saved.id, "Truck A", true)]);
  expect((await queue().list())[0]).toMatchObject({ attempts: 2, status: "blocked", last_error: "Truck A" });
  await queue().retry(saved.id);
  expect((await queue().list())[0]).toMatchObject({ attempts: 2, status: "pending", last_error: null });
  await queue().remove(saved.id);
  await queue().remove(saved.id);
  await queue().recordFailure(saved.id, "late", true);
  expect(await queue().list()).toEqual([]);
});

it("keeps separate drafts per trace type, copies inputs, and rejects invalid batches", async () => {
  const batch = batchDraft();
  const other = newTraceScanDraft(scope, { ...harvest, id: "other-type" });
  const saving = saveTraceScanDraft(batch);
  batch.link.details.note = "changed after save began";
  await saving;
  await saveTraceScanDraft(other);
  expect((await readTraceScanDraft(scope, harvest.id))!.link.details).toEqual({});
  expect(await readTraceScanDraft(scope, "other-type")).toEqual(other);
  for (const invalid of [other, updateBatchItems(batch, null, batch.children),
    updateBatchItems(batch, batch.parent, [batch.children[0], batch.children[0]])]) {
    await expect(queue().enqueue(invalid)).rejects.toThrow("one parent");
  }
});

it("ignores unrelated records and rolls back failed application checks", async () => {
  await addTrace({ id: "other", kind: "other", data: "keep" });
  expect(await queue().list()).toEqual([]);
  await expect(changeTrace("other", () => { throw new Error("Invalid change"); })).rejects.toThrow("Invalid change");
  expect(await getTrace("other")).toEqual({ id: "other", kind: "other", data: "keep" });
});
