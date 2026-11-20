/** @jest-environment jsdom */
import "../helpers/jsdomGlobals";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useLinkSync } from "@/lib/useLinkSync";
import { syncLinksOnce } from "@/lib/syncLinks";
import { memoryLinkQueue, queued } from "../helpers/traceScanFixtures";

jest.mock("@/lib/syncLinks", () => ({ syncLinksOnce: jest.fn() }));
const sync = jest.mocked(syncLinksOnce);
const result = { synced: 0, failed: 0, blocked: 0, skipped: true };
const client = {} as SupabaseClient;
beforeEach(() => { jest.clearAllMocks(); sync.mockResolvedValue(result); });
afterEach(() => jest.useRealTimers());

it("loads queued batches on mount and retries when the browser reconnects", async () => {
  const record = queued();
  const queue = memoryLinkQueue([record]);
  const { result: hook, unmount } = renderHook(() => useLinkSync({ queue, client }));
  await waitFor(() => expect(hook.current.pending).toEqual([record]));
  await act(async () => window.dispatchEvent(new Event("online")));
  expect(sync).toHaveBeenCalledTimes(2);
  const options = sync.mock.calls[0][0];
  expect(options.isActive!()).toBe(true);
  unmount();
  expect(options.isActive!()).toBe(false);
});

it("retries on the timer and releases it after unmount", async () => {
  jest.useFakeTimers();
  const queue = memoryLinkQueue();
  const { unmount } = renderHook(() => useLinkSync({ queue, client }));
  await act(async () => jest.advanceTimersByTimeAsync(0));
  await act(async () => jest.advanceTimersByTimeAsync(30_000));
  expect(sync).toHaveBeenCalledTimes(2);
  unmount();
  await act(async () => jest.advanceTimersByTimeAsync(30_000));
  expect(sync).toHaveBeenCalledTimes(2);
});

it("shows rejected batches and recovers from a storage error through Sync now", async () => {
  const record = queued({ status: "blocked", last_error: "Already linked" });
  const queue = memoryLinkQueue([record]);
  const { result: hook } = renderHook(() => useLinkSync({ queue, client }));
  await waitFor(() => expect(hook.current.lastError).toBe("Already linked"));
  sync.mockRejectedValueOnce(new Error("Storage unavailable"));
  await act(async () => hook.current.syncNow());
  expect(hook.current.pending).toEqual([record]);
  expect(hook.current.lastError).toBe("Storage unavailable");
  await queue.remove(record.id);
  await act(async () => hook.current.syncNow());
  expect(hook.current.pending).toEqual([]);
  expect(hook.current.lastError).toBeNull();
});

it("hides another account's pending batches and ignores old completions", async () => {
  const queue = memoryLinkQueue([queued()]);
  const other = memoryLinkQueue([]);
  const { result: hook, rerender } = renderHook(({ value }) => useLinkSync({ queue: value, client }), { initialProps: { value: queue } });
  await waitFor(() => expect(hook.current.pending).toHaveLength(1));
  let finish!: (value: typeof result) => void;
  sync.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  act(() => { void hook.current.syncNow(); });
  rerender({ value: other });
  expect(hook.current.pending).toEqual([]);
  await act(async () => finish(result));
  await waitFor(() => expect(sync).toHaveBeenCalledTimes(3));
  expect(hook.current.pending).toEqual([]);
});
