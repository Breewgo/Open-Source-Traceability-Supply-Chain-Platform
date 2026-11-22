/** @jest-environment jsdom */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { SupabaseClient } from "@supabase/supabase-js";
import TraceItemPicker from "@/components/TraceItemPicker";
import { fetchObjectRecords, type ObjectRecord } from "@/lib/objectRecords";

jest.mock("@/lib/objectRecords", () => ({ fetchObjectRecords: jest.fn() }));
const fetchRecords = jest.mocked(fetchObjectRecords);
const client = {} as SupabaseClient;
const records = Array.from({ length: 21 }, (_, index) => ({ id: `bin-${String(index).padStart(2, "0")}`, created_at: "2026-11-01" }));
const props = { client, typeId: "bins", typeName: "Bin", label: "Child items", selected: [] as string[], onChange: jest.fn() };
beforeEach(() => { jest.clearAllMocks(); fetchRecords.mockResolvedValue(records); });

it("paginates and searches registered items without discarding off-page selection", async () => {
  render(<TraceItemPicker {...props} selected={["bin-00"]} multiple />);
  await screen.findByRole("checkbox", { name: "Bin bin-00" });
  expect(screen.getAllByRole("checkbox")).toHaveLength(20);
  fireEvent.click(screen.getByRole("button", { name: "Next child items page" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Bin bin-20" }));
  expect(props.onChange).toHaveBeenLastCalledWith(["bin-00", "bin-20"]);
  fireEvent.click(screen.getByRole("button", { name: "Previous child items page" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Bin bin-00" }));
  expect(props.onChange).toHaveBeenLastCalledWith([]);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "bin-20" } });
  expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "missing" } });
  expect(screen.getByText("No items match your search.")).toBeTruthy();
});

it("supports a single parent and points users to registration when no items exist", async () => {
  const { rerender } = render(<TraceItemPicker {...props} label="Parent item" />);
  fireEvent.click(await screen.findByRole("radio", { name: "Bin bin-00" }));
  expect(props.onChange).toHaveBeenLastCalledWith(["bin-00"]);
  fetchRecords.mockResolvedValue([]);
  rerender(<TraceItemPicker {...props} typeId="empty" />);
  expect(await screen.findByText(/No registered Bin items/)).toBeTruthy();
});

it("shows load errors and recovers through retry while keeping selections", async () => {
  fetchRecords.mockRejectedValueOnce(new Error("Items unavailable"));
  render(<TraceItemPicker {...props} selected={["bin-00"]} multiple />);
  expect(await screen.findByText("Items unavailable")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Retry child items" }));
  const input = await screen.findByRole("checkbox", { name: "Bin bin-00" });
  expect((input as HTMLInputElement).checked).toBe(true);
});

it("aborts on cleanup and ignores a late result for an earlier type", async () => {
  let finish!: (value: ObjectRecord[]) => void;
  fetchRecords.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  const { rerender, unmount } = render(<TraceItemPicker {...props} />);
  await waitFor(() => expect(fetchRecords).toHaveBeenCalledTimes(1));
  const signal = fetchRecords.mock.calls[0][2]!;
  fetchRecords.mockResolvedValue([{ id: "new-item", created_at: "2026-11-01" }]);
  rerender(<TraceItemPicker {...props} typeId="new-type" />);
  expect(signal.aborted).toBe(true);
  await screen.findByText("Bin new-item");
  await act(async () => finish(records));
  expect(screen.queryByText("Bin bin-00")).toBeNull();
  unmount();
  expect(fetchRecords.mock.calls[1][2]!.aborted).toBe(true);
});
