/**
 * @jest-environment jsdom
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { useOpenReportCount } from "@/lib/useOpenReportCount";

const rpcReturning = (...rows: { customer: number; employee: number }[]) => {
  const rpc = jest.fn();
  for (const row of rows) rpc.mockResolvedValueOnce({ data: [row], error: null });
  return { rpc } as never as { rpc: jest.Mock };
};
const setVisibility = (state: "visible" | "hidden") => {
  Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
};

afterEach(() => {
  jest.useRealTimers();
  setVisibility("visible");
});

it("adds up open customer reports and help requests when the dashboard opens", async () => {
  const client = rpcReturning({ customer: 2, employee: 1 });
  const { result } = renderHook(() => useOpenReportCount(client as never));
  expect(result.current.count).toBeNull();
  await waitFor(() => expect(result.current.count).toBe(3));
  expect(client.rpc).toHaveBeenCalledWith("report_open_counts");
});

it("checks again every minute while visible, and when you come back to the tab", async () => {
  jest.useFakeTimers();
  const client = rpcReturning({ customer: 1, employee: 0 }, { customer: 4, employee: 0 }, { customer: 5, employee: 2 });
  const { result } = renderHook(() => useOpenReportCount(client as never));
  await act(async () => jest.advanceTimersByTimeAsync(0));
  expect(result.current.count).toBe(1);

  setVisibility("hidden");
  await act(async () => jest.advanceTimersByTimeAsync(60_000));
  expect(client.rpc).toHaveBeenCalledTimes(1); // not while the tab is hidden

  await act(async () => setVisibility("visible"));
  expect(result.current.count).toBe(4);
  await act(async () => jest.advanceTimersByTimeAsync(60_000));
  expect(result.current.count).toBe(7);
});

it("takes counts the Reports screen just loaded, over an older check still in flight", async () => {
  let answer: (value: unknown) => void = () => {};
  const client = { rpc: jest.fn(() => new Promise((resolve) => (answer = resolve))) };
  const { result } = renderHook(() => useOpenReportCount(client as never));
  await waitFor(() => expect(client.rpc).toHaveBeenCalled());
  act(() => result.current.set({ customer: 0, employee: 1 }));
  expect(result.current.count).toBe(1);
  await act(async () => answer({ data: [{ customer: 9, employee: 9 }], error: null }));
  expect(result.current.count).toBe(1);
});

it("stays hidden if the check fails or there's no database", async () => {
  const failing = { rpc: jest.fn().mockResolvedValue({ data: null, error: { message: "Only admins can see reports." } }) };
  const { result } = renderHook(() => useOpenReportCount(failing as never));
  await waitFor(() => expect(failing.rpc).toHaveBeenCalled());
  expect(result.current.count).toBeNull();

  const none = renderHook(() => useOpenReportCount(null));
  await act(async () => {});
  expect(none.result.current.count).toBeNull();
});

it("hides an old number when a later check fails", async () => {
  jest.useFakeTimers();
  const client = { rpc: jest.fn().mockResolvedValueOnce({ data: [{ customer: 2, employee: 0 }], error: null }).mockResolvedValueOnce({ data: null, error: { message: "offline" } }) };
  const { result } = renderHook(() => useOpenReportCount(client as never));
  await act(async () => jest.advanceTimersByTimeAsync(0));
  expect(result.current.count).toBe(2);
  await act(async () => jest.advanceTimersByTimeAsync(60_000));
  expect(result.current.count).toBeNull();
});

it("checks again straight away when the section changes, and keeps polling on every section", async () => {
  jest.useFakeTimers();
  const client = rpcReturning({ customer: 1, employee: 0 }, { customer: 2, employee: 0 }, { customer: 3, employee: 0 });
  const { result, rerender } = renderHook(({ section }) => useOpenReportCount(client as never, { refreshKey: section }), {
    initialProps: { section: "Object Data" },
  });
  await act(async () => jest.advanceTimersByTimeAsync(0));
  expect(result.current.count).toBe(1);
  rerender({ section: "Users" }); // no waiting for the next minute
  await act(async () => jest.advanceTimersByTimeAsync(0));
  expect(result.current.count).toBe(2);
  rerender({ section: "Reports" });
  await act(async () => jest.advanceTimersByTimeAsync(0));
  await act(async () => jest.advanceTimersByTimeAsync(60_000)); // still updating while the inbox is open
  expect(client.rpc).toHaveBeenCalledTimes(4);
  rerender({ section: "Reports" }); // same section: no extra check
  await act(async () => jest.advanceTimersByTimeAsync(0));
  expect(client.rpc).toHaveBeenCalledTimes(4);
});
