/** @jest-environment jsdom */
import "../helpers/jsdomGlobals";
import type { SupabaseClient } from "@supabase/supabase-js";
import { syncLinks, syncLinksOnce } from "@/lib/syncLinks";
import { memoryLinkQueue, queued, scope } from "../helpers/traceScanFixtures";

function fake() {
  const rpc = jest.fn().mockResolvedValue({ data: {}, error: null });
  return { rpc, client: { rpc } as unknown as SupabaseClient };
}
const online = () => true;

it("sends one immutable batch through the guarded RPC and removes it only after acknowledgement", async () => {
  const record = queued();
  const queue = memoryLinkQueue([record]);
  const { rpc, client } = fake();
  expect(await syncLinks({ queue, client, isOnline: online })).toEqual({ synced: 1, failed: 0, blocked: 0, skipped: false });
  expect(rpc).toHaveBeenCalledWith("sync_trace_link", {
    p_expected_user_id: scope.userId, p_expected_company_id: scope.companyId,
    p_trace_type_id: record.batch.traceType.id, p_link_id: record.id,
    p_parent_item_id: record.batch.parent!.id, p_child_item_ids: record.batch.link.child_item_ids,
    p_location_id: null, p_details: {}, p_linked_at: record.batch.parent!.scannedAt,
  });
  expect(await queue.list()).toEqual([]);
});

it("retains a lost response, stops the run, and retries exactly the same input", async () => {
  const records = [queued(), queued()];
  const queue = memoryLinkQueue(records);
  const { rpc, client } = fake();
  rpc.mockRejectedValueOnce(new Error("Connection lost"));
  expect(await syncLinks({ queue, client, isOnline: online })).toMatchObject({ failed: 1, synced: 0, blocked: 0, error: "Connection lost" });
  expect(rpc).toHaveBeenCalledTimes(1);
  expect((await queue.list())[0]).toMatchObject({ attempts: 1, status: "pending" });
  await syncLinks({ queue, client, isOnline: online });
  expect(rpc.mock.calls[1]).toEqual(rpc.mock.calls[0]);
  expect(await queue.list()).toEqual([]);
});

it("keeps a conflicting truck batch blocked while allowing unrelated batches to sync", async () => {
  const queue = memoryLinkQueue([queued(), queued()]);
  const { rpc, client } = fake();
  rpc.mockResolvedValueOnce({ data: null, error: { code: "23505", message: "Bin is already linked to Truck A." } });
  expect(await syncLinks({ queue, client, isOnline: online })).toMatchObject({ synced: 1, failed: 1, blocked: 1 });
  expect((await queue.list())[0]).toMatchObject({ status: "blocked", last_error: "Bin is already linked to Truck A." });
  rpc.mockClear();
  expect(await syncLinks({ queue, client, isOnline: online })).toMatchObject({ synced: 0, blocked: 1 });
  expect(rpc).not.toHaveBeenCalled();
});

it("skips missing clients, offline work and inactive sessions without deleting inputs", async () => {
  const queue = memoryLinkQueue([queued()]);
  const { rpc, client } = fake();
  for (const options of [{ client: null }, { client, isOnline: () => false }, { client, isActive: () => false }]) {
    expect((await syncLinks({ queue, isOnline: online, ...options })).skipped).toBe(true);
  }
  expect(rpc).not.toHaveBeenCalled();
  expect(await queue.list()).toHaveLength(1);
});

it("stops before another batch if the account changes during a request", async () => {
  let active = true;
  const queue = memoryLinkQueue([queued(), queued()]);
  const { rpc, client } = fake();
  rpc.mockImplementation(async () => { active = false; return { data: {}, error: null }; });
  await syncLinks({ queue, client, isOnline: online, isActive: () => active });
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(await queue.list()).toHaveLength(1);
});

it("shares a run per queue without blocking another user's queue", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const firstQueue = memoryLinkQueue([queued()]);
  const { rpc, client } = fake();
  rpc.mockImplementationOnce(async () => { await gate; return { data: {}, error: null }; });
  const first = syncLinksOnce({ queue: firstQueue, client, isOnline: online });
  expect(syncLinksOnce({ queue: firstQueue, client, isOnline: online })).toBe(first);
  const secondQueue = memoryLinkQueue([queued()]);
  expect((await syncLinksOnce({ queue: secondQueue, client, isOnline: online })).synced).toBe(1);
  release();
  await first;
});

it("propagates device failures and leaves the server-acknowledged batch available for idempotent retry", async () => {
  const queue = memoryLinkQueue([queued()]);
  queue.remove = jest.fn().mockRejectedValue(new Error("Device storage failed"));
  const { client } = fake();
  await expect(syncLinks({ queue, client, isOnline: online })).rejects.toThrow("Device storage failed");
  expect(await queue.list()).toHaveLength(1);
});
