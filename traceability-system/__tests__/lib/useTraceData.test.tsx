/** @jest-environment jsdom */
import { act, renderHook, waitFor } from "@testing-library/react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useTraceData } from "@/lib/useTraceData";
import { listItemTypes } from "@/lib/itemTypes";
import { listLocations } from "@/lib/links";
import { fetchTraceEvents, fetchTraceTypes, subscribeToTraceData } from "@/lib/traceData";
import { harvest, parentType, traceEvent } from "../helpers/traceFixtures";

jest.mock("@/lib/itemTypes", () => ({ listItemTypes: jest.fn() }));
jest.mock("@/lib/links", () => ({ listLocations: jest.fn() }));
jest.mock("@/lib/traceData", () => ({ fetchTraceEvents: jest.fn(), fetchTraceTypes: jest.fn(), subscribeToTraceData: jest.fn() }));
const types = jest.mocked(fetchTraceTypes);
const events = jest.mocked(fetchTraceEvents);
const subscribe = jest.mocked(subscribeToTraceData);
const client = {} as SupabaseClient;
let change: () => void;
let status: (value: string) => void;
let stop: jest.Mock;
beforeEach(() => {
  jest.clearAllMocks();
  types.mockResolvedValue([harvest]);
  events.mockResolvedValue([traceEvent()]);
  jest.mocked(listItemTypes).mockResolvedValue([parentType]);
  jest.mocked(listLocations).mockResolvedValue([]);
  stop = jest.fn();
  subscribe.mockImplementation((_client, onChange, onStatus) => { change = onChange; status = onStatus; return stop; });
});

it("loads a coherent snapshot and catches up on realtime subscription/reconnect", async () => {
  const { result, unmount } = renderHook(() => useTraceData(client));
  expect(result.current.loading).toBe(true);
  await waitFor(() => expect(result.current.data?.types).toEqual([harvest]));
  expect(result.current.data).toMatchObject({ events: [traceEvent()], itemTypes: [parentType], locations: [] });
  await act(async () => status("SUBSCRIBED"));
  expect(result.current.live).toBe(true);
  events.mockResolvedValue([]);
  await act(async () => change());
  expect(result.current.data?.events).toEqual([]);
  act(() => status("CHANNEL_ERROR"));
  expect(result.current.live).toBe(false);
  unmount();
  expect(stop).toHaveBeenCalledTimes(1);
});

it("retains usable data after a failed refresh, then clears the error on retry", async () => {
  const { result } = renderHook(() => useTraceData(client));
  await waitFor(() => expect(result.current.data).not.toBeNull());
  events.mockRejectedValueOnce(new Error("Connection lost"));
  await act(async () => { await result.current.reload(); });
  expect(result.current.error).toBe("Connection lost");
  expect(result.current.data?.events).toEqual([traceEvent()]);
  expect(result.current.loading).toBe(false);
  await act(async () => { await result.current.reload(); });
  expect(result.current.error).toBe("");
});

it("ignores an older load completing after a newer refresh", async () => {
  let finish!: (value: ReturnType<typeof traceEvent>[]) => void;
  events.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  const { result } = renderHook(() => useTraceData(client));
  await waitFor(() => expect(events).toHaveBeenCalledTimes(1));
  events.mockResolvedValue([]);
  await act(async () => { await result.current.reload(); });
  await act(async () => finish([traceEvent()]));
  expect(result.current.data?.events).toEqual([]);
});

it("ignores an older failure and in-flight loads after cleanup", async () => {
  let reject!: (cause: Error) => void;
  events.mockReturnValueOnce(new Promise((_resolve, fail) => { reject = fail; }));
  const { result, unmount } = renderHook(() => useTraceData(client));
  await waitFor(() => expect(events).toHaveBeenCalledTimes(1));
  await act(async () => { await result.current.reload(); });
  await act(async () => reject(new Error("Old error")));
  expect(result.current.error).toBe("");
  let finish!: (value: ReturnType<typeof traceEvent>[]) => void;
  events.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  act(() => { void result.current.reload(); });
  unmount();
  await act(async () => finish([traceEvent()]));
  expect(stop).toHaveBeenCalledTimes(1);
});

it("does not expose the previous company's data when the client changes", async () => {
  const { result, rerender } = renderHook(({ value }) => useTraceData(value), { initialProps: { value: client } });
  await waitFor(() => expect(result.current.data).not.toBeNull());
  const other = {} as SupabaseClient;
  rerender({ value: other });
  expect(result.current.data).toBeNull();
  expect(stop).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(result.current.data?.client).toBe(other));
});

it("exposes an initial failure and supports retry", async () => {
  events.mockRejectedValueOnce("Server unavailable");
  const { result } = renderHook(() => useTraceData(client));
  await waitFor(() => expect(result.current.error).toBe("Server unavailable"));
  expect(result.current.data).toBeNull();
  expect(result.current.loading).toBe(false);
  await act(async () => { await result.current.reload(); });
  expect(result.current.data?.types).toEqual([harvest]);
});
