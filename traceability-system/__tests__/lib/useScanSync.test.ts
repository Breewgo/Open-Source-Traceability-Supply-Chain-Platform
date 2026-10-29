/**
 * @jest-environment jsdom
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { useOnline, useScanSync } from "@/lib/useScanSync";
import { newScan } from "@/lib/scanQueue";
import { fakeSupabase } from "../helpers/fakeSupabase";
import { memoryQueue } from "../helpers/memoryQueue";

const scan = () => newScan({ itemId: "item-1", userId: "user-1", companyId: "co-1" });

function setOnline(value: boolean) {
  Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => value });
}

afterEach(() => setOnline(true));

it("syncs queued scans as soon as the screen opens", async () => {
  const queue = memoryQueue([scan()]);
  const client = fakeSupabase();
  const { result } = renderHook(() => useScanSync({ queue, client }));

  await waitFor(() => expect(result.current.lastResult).toMatchObject({ synced: 1 }));
  expect(result.current.pending).toEqual([]);
  expect(client.rows.size).toBe(1);
});

it("waits while offline, then syncs when the browser fires 'online'", async () => {
  setOnline(false);
  const queue = memoryQueue([scan()]);
  const client = fakeSupabase();
  const { result } = renderHook(() => useScanSync({ queue, client }));

  await waitFor(() => expect(result.current.lastResult).toMatchObject({ skipped: true }));
  expect(result.current.pending).toHaveLength(1);

  setOnline(true);
  await act(async () => {
    window.dispatchEvent(new Event("online"));
  });

  await waitFor(() => expect(result.current.pending).toEqual([]));
  expect(client.rows.size).toBe(1);
});

it("syncNow sends a scan queued after the screen opened", async () => {
  const queue = memoryQueue();
  const client = fakeSupabase();
  const { result } = renderHook(() => useScanSync({ queue, client }));
  await waitFor(() => expect(result.current.lastResult).not.toBeNull());

  await queue.enqueue(scan());
  await act(() => result.current.syncNow());

  expect(result.current.pending).toEqual([]);
  expect(client.rows.size).toBe(1);
});

it("useOnline follows the browser's online and offline events", async () => {
  setOnline(false);
  const { result } = renderHook(() => useOnline());
  await waitFor(() => expect(result.current).toBe(false));

  setOnline(true);
  await act(async () => {
    window.dispatchEvent(new Event("online"));
  });
  expect(result.current).toBe(true);

  setOnline(false);
  await act(async () => {
    window.dispatchEvent(new Event("offline"));
  });
  expect(result.current).toBe(false);
});

it("reports a sync that throws instead of crashing", async () => {
  const queue = memoryQueue([scan()]);
  const broken = { from: () => { throw new Error("boom"); } } as never;
  const { result } = renderHook(() => useScanSync({ queue, client: broken }));
  await waitFor(() => expect(result.current.lastResult).toMatchObject({ failed: 1 }));
  expect(result.current.pending).toHaveLength(1);
});
