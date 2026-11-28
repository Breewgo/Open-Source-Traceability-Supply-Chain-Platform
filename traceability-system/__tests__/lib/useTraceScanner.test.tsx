/** @jest-environment jsdom */
import "../helpers/jsdomGlobals";
import "fake-indexeddb/auto";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { clearTraces } from "../../lib/database.js";
import { linkQueueFor } from "@/lib/linkQueue";
import { useTraceScanner } from "@/lib/useTraceScanner";
import * as drafts from "@/lib/traceScanDrafts";
import { lookupScannedItem, readScanCatalog, refreshScanCatalog } from "@/lib/scanCatalog";
import { CHILD_ID, CHILD_TYPE, PARENT_ID, PARENT_TYPE, harvest } from "../helpers/traceFixtures";
import { scope } from "../helpers/traceScanFixtures";

jest.mock("@/lib/scanCatalog", () => ({ lookupScannedItem: jest.fn(), readScanCatalog: jest.fn(), refreshScanCatalog: jest.fn() }));
jest.mock("@/lib/traceScanDrafts", () => ({ ...jest.requireActual("@/lib/traceScanDrafts"), saveTraceScanDraft: jest.fn() }));
const lookup = jest.mocked(lookupScannedItem);
const readCatalog = jest.mocked(readScanCatalog);
const refreshCatalog = jest.mocked(refreshScanCatalog);
const client = {} as SupabaseClient;
const CHILD2 = "bbbbbbbb-0000-4000-8000-000000000002";
const TRUCK = "cccccccc-0000-4000-8000-000000000001";
const shipping = { ...harvest, id: "shipping", name: "Truck loading", parent_name: "Truck", parent_type_id: "truck-type" };
const catalog = { types: [harvest, shipping], locations: [] };
beforeEach(async () => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
  jest.mocked(drafts.saveTraceScanDraft).mockReset().mockImplementation(jest.requireActual<typeof drafts>("@/lib/traceScanDrafts").saveTraceScanDraft);
  await clearTraces();
  localStorage.clear(); // the last trace type used is remembered per person
  readCatalog.mockResolvedValue(catalog);
  refreshCatalog.mockResolvedValue(catalog);
  lookup.mockImplementation(async (_client, _scope, id, expected, online, now) => {
    const actual = id === PARENT_ID ? PARENT_TYPE : id === TRUCK ? "truck-type" : CHILD_TYPE;
    if (actual !== expected.id) throw new Error(`Expected a ${expected.name} QR code.`);
    return { id, typeId: online ? actual : null, typeName: expected.name, verified: online, scannedAt: now!.toISOString() };
  });
});

async function setup(online = true) {
  const queue = linkQueueFor(scope.userId, scope.companyId);
  const onQueued = jest.fn();
  const rendered = renderHook(({ value }) => useTraceScanner({ client, queue: value, online, onQueued }), { initialProps: { value: queue } });
  await waitFor(() => expect(rendered.result.current.loading).toBe(false));
  return { ...rendered, queue, onQueued };
}
async function scan(result: Awaited<ReturnType<typeof setup>>["result"], id: string) {
  await act(async () => { await result.current.scan(id); });
}

it("requires the configured parent, collects many unique children and retains capture times", async () => {
  const { result } = await setup();
  await scan(result, CHILD_ID);
  expect(result.current.error).toBe("Expected a Field QR code.");
  await scan(result, PARENT_ID);
  const capturedAt = result.current.batch!.parent!.scannedAt;
  expect(result.current.phase).toBe("children");
  await act(async () => { await Promise.all([result.current.scan(CHILD_ID), result.current.scan(CHILD_ID), result.current.scan(CHILD2)]); });
  expect(result.current.batch!.children.map((item) => item.id)).toEqual([CHILD_ID, CHILD2]);
  expect(result.current.batch!.link.linked_at).toBe(capturedAt);
  await scan(result, PARENT_ID); // The parent's QR can remain in the camera frame.
  expect(result.current.batch!.children).toHaveLength(2);
  expect((await drafts.readTraceScanDraft(scope, harvest.id))!.children).toHaveLength(2);
});

it("preserves independent workflow drafts and restores them after switching", async () => {
  const { result } = await setup();
  await scan(result, PARENT_ID);
  await scan(result, CHILD_ID);
  const id = result.current.batch!.link.link_id;
  act(() => result.current.selectType(shipping.id));
  await waitFor(() => expect(result.current.batch!.traceType.id).toBe(shipping.id));
  await waitFor(() => expect(result.current.loading).toBe(false));
  await scan(result, TRUCK);
  await scan(result, CHILD2);
  act(() => result.current.selectType(harvest.id));
  await waitFor(() => expect(result.current.batch!.traceType.id).toBe(harvest.id));
  expect(result.current.batch!.link.link_id).toBe(id);
  expect(result.current.batch!.children.map((item) => item.id)).toEqual([CHILD_ID]);
});

it("reopens the trace type you were last using, with its draft, when the scanner comes back", async () => {
  const first = await setup();
  act(() => first.result.current.selectType(shipping.id));
  await waitFor(() => expect(first.result.current.batch!.traceType.id).toBe(shipping.id));
  await waitFor(() => expect(first.result.current.loading).toBe(false));
  await scan(first.result, TRUCK);
  first.unmount(); // e.g. opening Help

  const again = await setup();
  await waitFor(() => expect(again.result.current.batch!.traceType.id).toBe(shipping.id));
  expect(again.result.current.batch!.parent!.id).toBe(TRUCK);

  // another person on the same phone starts on the first type, not this one's choice
  again.unmount();
  const otherQueue = linkQueueFor("user-2", scope.companyId);
  const onQueued = jest.fn();
  const other = renderHook(() => useTraceScanner({ client, queue: otherQueue, online: true, onQueued }));
  await waitFor(() => expect(other.result.current.batch?.traceType.id).toBe(harvest.id));
});

it("starts on the first type when the device can't remember", async () => {
  jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
  jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  const { result } = await setup();
  await waitFor(() => expect(result.current.batch!.traceType.id).toBe(harvest.id));
  act(() => result.current.selectType(shipping.id)); // can't save the choice, but switching still works
  await waitFor(() => expect(result.current.batch!.traceType.id).toBe(shipping.id));
});

it("rejects malformed codes, prevents a different parent replacing a populated batch, and removes children", async () => {
  const { result } = await setup();
  await scan(result, "restaurant-menu");
  expect(result.current.error).toContain("isn't an item");
  act(() => result.current.setPhase("children"));
  expect(result.current.error).toBe("Scan the parent item first.");
  await scan(result, PARENT_ID);
  await scan(result, CHILD_ID);
  act(() => result.current.setPhase("parent"));
  lookup.mockResolvedValueOnce({ id: TRUCK, typeId: PARENT_TYPE, typeName: "Field", verified: true, scannedAt: "2026-11-01" });
  await scan(result, TRUCK);
  expect(result.current.error).toContain("Remove the child items");
  expect(result.current.batch!.parent!.id).toBe(PARENT_ID);
  act(() => result.current.removeChild(CHILD_ID));
  expect(result.current.batch!.children).toEqual([]);
  expect(result.current.phase).toBeNull();
});

it("ignores delayed lookups after a workflow change or unmount", async () => {
  const { result, unmount } = await setup();
  let finish!: (item: drafts.ScannedItem) => void;
  lookup.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  act(() => { void result.current.scan(PARENT_ID); });
  act(() => result.current.selectType(shipping.id));
  await waitFor(() => expect(result.current.batch!.traceType.id).toBe(shipping.id));
  await act(async () => finish({ id: PARENT_ID, typeId: PARENT_TYPE, typeName: "Field", verified: true, scannedAt: "2026-11-01" }));
  expect(result.current.batch!.parent).toBeNull();
  lookup.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  act(() => { void result.current.scan(TRUCK); });
  unmount();
  await act(async () => finish({ id: TRUCK, typeId: "truck-type", typeName: "Truck", verified: true, scannedAt: "2026-11-01" }));
  expect((await drafts.readTraceScanDraft(scope, shipping.id))!.parent).toBeNull();
});

it("keeps unknown offline codes visibly unverified and refuses uncached first use", async () => {
  const { result, unmount } = await setup(false);
  await scan(result, PARENT_ID);
  await scan(result, CHILD_ID);
  expect(result.current.batch!.parent!.verified).toBe(false);
  expect(result.current.batch!.children[0].verified).toBe(false);
  unmount();
  readCatalog.mockResolvedValue(null);
  const next = await setup(false);
  expect(next.result.current.catalog).toBeNull();
  expect(next.result.current.error).toContain("Connect once");
});

it("keeps accepted inputs after a storage failure and explicitly retries saving them", async () => {
  const { result } = await setup();
  jest.mocked(drafts.saveTraceScanDraft).mockRejectedValueOnce(new Error("Disk full"));
  await scan(result, PARENT_ID);
  expect(result.current.storageError).toBe(true);
  expect(result.current.batch!.parent!.id).toBe(PARENT_ID);
  expect(result.current.error).toContain("Disk full");
  await act(async () => result.current.retryStorage());
  expect(result.current.storageError).toBe(false);
  expect((await drafts.readTraceScanDraft(scope, harvest.id))!.parent!.id).toBe(PARENT_ID);
});

it("queues one complete immutable batch, blocks duplicate submits and starts a new draft", async () => {
  const { result, queue, onQueued } = await setup();
  await scan(result, PARENT_ID);
  await scan(result, CHILD_ID);
  const original = structuredClone(result.current.batch!);
  act(() => result.current.metadata(null, "My notes"));
  await act(async () => { await Promise.all([result.current.submit(), result.current.submit()]); });
  expect(await queue.list()).toHaveLength(1);
  expect((await queue.list())[0]).toMatchObject({ id: original.link.link_id,
    batch: { link: { child_item_ids: [CHILD_ID], parent_item_id: PARENT_ID, details: { note: "My notes" }, linked_at: original.link.linked_at } } });
  expect(onQueued).toHaveBeenCalledTimes(1);
  expect(result.current.batch!.children).toEqual([]);
  expect(result.current.batch!.link.link_id).not.toBe(original.link.link_id);
  expect(result.current.notice).toContain("saved on this device");
});

it("retains the entire batch when queue handoff fails, then submits the same identity on retry", async () => {
  const { result, queue } = await setup();
  const enqueue = jest.spyOn(queue, "enqueue").mockRejectedValueOnce(new Error("Queue unavailable"));
  await act(async () => result.current.submit());
  expect(result.current.error).toContain("at least one child");
  await scan(result, PARENT_ID);
  await scan(result, CHILD_ID);
  const id = result.current.batch!.link.link_id;
  await act(async () => result.current.submit());
  expect(result.current.error).toBe("Queue unavailable");
  expect(result.current.batch!.link.link_id).toBe(id);
  expect(result.current.batch!.children).toHaveLength(1);
  await act(async () => result.current.submit());
  expect(enqueue.mock.calls[1]).toEqual(enqueue.mock.calls[0]);
});

it("refreshes cached configuration safely and disables drafts whose hierarchy changed", async () => {
  const { result } = await setup();
  await scan(result, PARENT_ID);
  refreshCatalog.mockRejectedValueOnce(new Error("Connection lost; using saved trace types."));
  await act(async () => result.current.refresh());
  expect(result.current.error).toContain("Connection lost");
  expect(result.current.batch!.parent!.id).toBe(PARENT_ID);
  refreshCatalog.mockResolvedValue({ types: [{ ...harvest, child_type_id: "changed-child-type" }], locations: [] });
  await act(async () => result.current.refresh());
  expect(result.current.configured).toBe(false);
  expect(result.current.phase).toBeNull();
  await act(async () => result.current.startNew());
  expect(result.current.configured).toBe(true);
  expect(result.current.batch!.parent).toBeNull();
});

it("does not show or mutate another account's batch after an account change", async () => {
  const { result, rerender } = await setup();
  await scan(result, PARENT_ID);
  rerender({ value: linkQueueFor("other-user", scope.companyId) });
  expect(result.current.batch).toBeNull();
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.batch!.parent).toBeNull();
  expect(result.current.batch!.userId).toBe("other-user");
});
