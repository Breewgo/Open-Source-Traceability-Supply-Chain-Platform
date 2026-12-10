/** @jest-environment jsdom */
import "../helpers/modalDialog";
import "../helpers/jsdomGlobals";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { SupabaseClient } from "@supabase/supabase-js";
import TraceDataLive from "@/components/TraceDataLive";
import { useTraceData } from "@/lib/useTraceData";
import { fetchObjectRecords } from "@/lib/objectRecords";
import { qrSvgDataUrl } from "@/lib/qrImage";
import { CHILD_ID, PARENT_ID, PARENT_TYPE, childType, harvest, parentType, traceEvent } from "../helpers/traceFixtures";
import type { TraceEvent, TraceType } from "@/lib/traceData";

jest.mock("@/lib/useTraceData", () => ({ useTraceData: jest.fn() }));
jest.mock("@/lib/objectRecords", () => ({ ...jest.requireActual("@/lib/objectRecords"), fetchObjectRecords: jest.fn() }));
jest.mock("@/lib/qrImage", () => ({ qrSvgDataUrl: jest.fn() }));
const useData = jest.mocked(useTraceData);

function setupClient() {
  const query = {} as {
    select: jest.Mock;
    not: jest.Mock;
    order: jest.Mock;
    limit: jest.Mock;
  };
  query.select = jest.fn(() => query);
  query.not = jest.fn(() => query);
  query.order = jest.fn(() => query);
  query.limit = jest.fn(async () => ({ data: [], error: null }));
  const channel = {} as { on: jest.Mock; subscribe: jest.Mock };
  channel.on = jest.fn(() => channel);
  channel.subscribe = jest.fn(() => channel);
  const rpc = jest.fn().mockResolvedValue({ data: harvest, error: null });
  const client = {
    rpc,
    from: jest.fn(() => query),
    channel: jest.fn(() => channel),
    removeChannel: jest.fn(),
  } as unknown as SupabaseClient;
  return { client, rpc, query, channel };
}

function setup(events: TraceEvent[] = [traceEvent()], types: TraceType[] = [{ ...harvest, instance_count: events.length }],
  itemTypes = [parentType, childType]) {
  const { client, rpc, query, channel } = setupClient();
  const reload = jest.fn().mockResolvedValue(undefined);
  const state = { data: { client, types, events, itemTypes, locations: [] },
    error: "", loading: false, live: true, reload };
  useData.mockReturnValue(state);
  const rendered = render(<TraceDataLive client={client} origin="https://farm.example" />);
  return { ...rendered, state, client, rpc, reload, query, channel };
}

function openDeleteConfirmation(name = "Harvest") {
  fireEvent.click(screen.getByRole("button", { name: `Actions for ${name} ${traceEvent().link_id}` }));
  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  return screen.getByRole("alertdialog", { name: `Delete ${name} instance?` });
}

beforeEach(() => {
  jest.clearAllMocks();
  window.print = jest.fn();
  jest.mocked(qrSvgDataUrl).mockResolvedValue("data:image/svg+xml,%3Csvg%2F%3E");
  jest.mocked(fetchObjectRecords).mockImplementation(async (_client, type) => [
    { id: type === PARENT_TYPE ? PARENT_ID : CHILD_ID, created_at: "2026-11-01" },
  ]);
});
afterEach(() => { jest.restoreAllMocks(); });

it("renders actual linking events and opens complete details", () => {
  setup();
  expect(screen.getByText("Field 00000001")).toBeTruthy();
  expect(screen.getByText("Bin 00000001")).toBeTruthy();
  expect(screen.getByText("Ana")).toBeTruthy();
  expect(screen.getByText("Live: trace changes appear automatically.")).toBeTruthy();
  const search = screen.getByRole("searchbox");
  fireEvent.change(search, { target: { value: "Ana" } });
  const opener = screen.getByRole("button", { name: /Actions for Harvest/ });
  const url = window.location.href;
  opener.focus();
  fireEvent.click(opener);
  fireEvent.click(screen.getByRole("button", { name: "Details" }));
  const popup = screen.getByRole("dialog", { name: "Harvest instance" });
  const details = within(popup).getByRole("region", { name: "Trace details" });
  expect(within(details).getByText(traceEvent().link_id)).toBeTruthy();
  expect(within(details).getByRole("link", { name: `Bin ${CHILD_ID}` }).getAttribute("href")).toBe(`/trace/${CHILD_ID}`);
  fireEvent.click(screen.getByRole("button", { name: "Close details" }));
  expect(screen.queryByRole("region", { name: "Trace details" })).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(opener);
  expect(search).toHaveProperty("value", "Ana");
  expect(window.location.href).toBe(url);
});

it("adds a named trace through the real data helper then refreshes", async () => {
  const { rpc, reload } = setup([], []);
  fireEvent.click(screen.getByRole("button", { name: /Add Trace/ }));
  expect(screen.getByRole("dialog", { name: "Add Trace" })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Trace name"), { target: { value: "Harvest" } });
  fireEvent.change(screen.getByLabelText("Parent Item type"), { target: { value: PARENT_TYPE } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save trace" })));
  expect(rpc).toHaveBeenCalledWith("create_trace_type", {
    p_id: expect.any(String), p_name: "Harvest", p_parent_type_id: PARENT_TYPE,
  });
  expect(screen.getByRole("status").textContent).toBe("Trace added.");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(reload).toHaveBeenCalledTimes(1);
});

it("confirms removal, retains server errors, and allows retry", async () => {
  const { rpc, reload } = setup([]);
  rpc.mockResolvedValueOnce({ data: null, error: { message: "Connection lost" } });
  fireEvent.click(screen.getByRole("button", { name: /Remove Trace/ }));
  expect(screen.getByRole("alertdialog")).toBeTruthy();
  expect(rpc).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Confirm removal" })));
  expect(screen.getByRole("alert").textContent).toBe("Connection lost");
  expect(screen.getByRole("alertdialog")).toBeTruthy();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Confirm removal" })));
  expect(rpc).toHaveBeenLastCalledWith("remove_trace_type", { p_id: harvest.id });
  expect(screen.getByRole("status").textContent).toBe("Trace removed.");
  expect(reload).toHaveBeenCalledTimes(1);
});

it("protects traces with instances and cancels unused-type removal without a write", () => {
  const { rpc, state, client, rerender } = setup();
  fireEvent.click(screen.getByRole("button", { name: /Remove Trace/ }));
  const popup = within(screen.getByRole("alertdialog", { name: "Remove Harvest?" }));
  expect(popup.getByRole("alert").textContent).toBe("This trace has instances and cannot be removed.");
  expect(popup.queryByRole("button", { name: "Confirm removal" })).toBeNull();
  fireEvent.click(popup.getByRole("button", { name: "OK" }));
  expect(rpc).not.toHaveBeenCalled();
  useData.mockReturnValue({ ...state, data: { ...state.data, types: [harvest], events: [] } });
  rerender(<TraceDataLive client={client} />);
  fireEvent.click(screen.getByRole("button", { name: /Remove Trace/ }));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(rpc).not.toHaveBeenCalled();
});

it("confirms deleting an instance, refreshes the count, and allows removing the emptied type", async () => {
  const { client, reload, rpc, rerender, state } = setup();
  fireEvent.click(screen.getByRole("checkbox", { name: "Select all records on this page" }));
  const dialog = openDeleteConfirmation();
  expect(within(dialog).getByText(traceEvent().link_id)).toBeTruthy();
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(rpc).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: /Actions for Harvest/ })).toBeTruthy();

  reload.mockImplementationOnce(async () => {
    useData.mockReturnValue({ ...state, data: { ...state.data, events: [], types: [harvest] } });
    rerender(<TraceDataLive client={client} />);
  });
  const confirmation = within(openDeleteConfirmation());
  await act(async () => fireEvent.click(confirmation.getByRole("button", { name: "Yes, delete" })));
  expect(rpc).toHaveBeenCalledWith("delete_trace_instance", { p_link_id: traceEvent().link_id });
  expect(screen.getByRole("status").textContent).toBe("Trace instance deleted.");
  expect(screen.getByText("No harvest records yet.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Print QR" })).toHaveProperty("disabled", true);
  expect(reload).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole("button", { name: /Remove Trace/ }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Confirm removal" })));
  expect(rpc).toHaveBeenLastCalledWith("remove_trace_type", { p_id: harvest.id });
});

it("keeps a failed deletion open for retry and hides the deleted record if refreshing fails", async () => {
  const { client, rpc, reload, rerender, state } = setup([traceEvent({ trace_type_id: null })], []);
  let finish!: (result: { error: { message: string } }) => void;
  rpc.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
  const dialog = openDeleteConfirmation("Uncategorized");
  const confirm = within(dialog).getByRole("button", { name: "Yes, delete" });
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  fireEvent(dialog, new Event("cancel", { cancelable: true }));
  expect(screen.getByRole("alertdialog")).toBe(dialog);
  expect(confirm).toHaveProperty("disabled", true);
  expect(rpc).toHaveBeenCalledTimes(1);
  await act(async () => finish({ error: { message: "Connection lost" } }));
  expect(within(dialog).getByRole("alert").textContent).toBe("Connection lost");
  expect(reload).not.toHaveBeenCalled();

  reload.mockImplementationOnce(async () => {
    useData.mockReturnValue({ ...state, error: "Refresh failed" });
    rerender(<TraceDataLive client={client} />);
  });
  await act(async () => fireEvent.click(confirm));
  expect(rpc.mock.calls).toEqual([
    ["delete_trace_instance", { p_link_id: traceEvent().link_id }],
    ["delete_trace_instance", { p_link_id: traceEvent().link_id }],
  ]);
  expect(screen.getByRole("alert").textContent).toBe("Refresh failed");
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(screen.queryByRole("button", { name: /Actions for Uncategorized/ })).toBeNull();
});

it("creates an instance through the transactional typed-link helper", async () => {
  const { rpc, reload } = setup([]);
  rpc.mockResolvedValue({ data: traceEvent(), error: null });
  fireEvent.click(screen.getByRole("button", { name: /Create instance/ }));
  expect(screen.getByRole("dialog", { name: "Create Harvest instance" })).toBeTruthy();
  fireEvent.click(await screen.findByRole("radio", { name: `Field ${PARENT_ID}` }));
  fireEvent.click(await screen.findByRole("checkbox", { name: `Bin ${CHILD_ID}` }));
  fireEvent.change(screen.getByLabelText("Notes (optional)"), { target: { value: "Admin input" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save instance" })));
  expect(rpc).toHaveBeenCalledWith("create_trace_link", {
    p_trace_type_id: harvest.id, p_link_id: expect.any(String), p_parent_item_id: PARENT_ID,
    p_child_item_ids: [CHILD_ID], p_location_id: null, p_details: { note: "Admin input" }, p_linked_at: expect.any(String),
  });
  expect(screen.getByRole("status").textContent).toBe("Trace instance created.");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(reload).toHaveBeenCalledTimes(1);
});

it("opens the edit action from an uncategorized row and reloads on save", async () => {
  const record = traceEvent({ trace_type_id: null });
  const { rpc, reload } = setup([record], []);
  expect(screen.getByRole("columnheader", { name: "Parent Item" })).toBeTruthy();
  expect(screen.getByRole("columnheader", { name: "Linked Items" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Actions for Uncategorized/ }));
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  const editor = within(screen.getByRole("dialog", { name: "Edit Uncategorized instance" }));
  expect(await editor.findByRole("group", { name: "Linked Items (Bin)" })).toBeTruthy();
  fireEvent.change(editor.getByLabelText("Notes (optional)"), { target: { value: "Revised" } });
  await act(async () => fireEvent.click(editor.getByRole("button", { name: "Save changes" })));
  expect(rpc).toHaveBeenCalledWith("update_trace_instance", expect.objectContaining({ p_link_id: record.link_id, p_details: { note: "Revised" } }));
  expect(screen.getByRole("status").textContent).toBe("Trace instance updated.");
  expect(reload).toHaveBeenCalledTimes(1);
});

it("loads fields for selected children, allows retry, and prints each child once with its item consumer URL", async () => {
  const bin = { ...childType, fields: [{ id: "bin-name", key: "bin_name", label: "Bin Name", field_type: "text" as const,
    required: true, is_public: true, options: [] }] };
  const { query, client } = setup([traceEvent(), traceEvent({ link_id: "second" })], undefined, [parentType, bin]);
  const filter = jest.fn(() => query);
  Object.assign(query, { in: filter, abortSignal: jest.fn()
    .mockResolvedValueOnce({ data: null, error: { message: "Connection lost" } })
    .mockResolvedValue({ data: [{ id: CHILD_ID, created_at: "2026-10-01", item_type_id: bin.id,
      data: { bin_name: "Orchard bin" } }], error: null }) });
  fireEvent.click(screen.getByRole("checkbox", { name: "Select all records on this page" }));
  fireEvent.click(screen.getByRole("button", { name: "Print QR" }));
  const options = within(screen.getByRole("dialog", { name: "Print QR labels" }));
  expect(await options.findByRole("alert")).toHaveProperty("textContent", "Connection lost");
  fireEvent.click(options.getByRole("button", { name: "Retry loading fields" }));
  fireEvent.click(await options.findByRole("checkbox", { name: "Bin Name" }));
  await act(async () => fireEvent.click(options.getByRole("button", { name: "Print" })));
  expect(client.from).toHaveBeenCalledWith("items");
  expect(filter.mock.calls).toEqual([["id", [CHILD_ID]], ["id", [CHILD_ID]]]);
  expect(qrSvgDataUrl).toHaveBeenCalledTimes(1);
  expect(qrSvgDataUrl).toHaveBeenCalledWith(`https://farm.example/trace/${CHILD_ID}`);
  expect(within(screen.getByRole("region", { name: "Object QR labels" })).getByText("Orchard bin")).toBeTruthy();
  expect(window.print).toHaveBeenCalledTimes(1);
  await act(async () => window.dispatchEvent(new Event("afterprint")));
  expect(document.querySelector("[data-object-qr-sheet]")).toBeNull();
});

it("exports full trace records as a dated CSV and releases its download URL", async () => {
  const blobs: Blob[] = [];
  URL.createObjectURL = jest.fn((blob: Blob) => (blobs.push(blob), "blob:traces"));
  URL.revokeObjectURL = jest.fn();
  const names: string[] = [];
  jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download); });
  setup();
  fireEvent.click(screen.getByRole("button", { name: "Export" }));
  expect(blobs).toHaveLength(1);
  expect(blobs[0].type).toBe("text/csv;charset=utf-8");
  expect(names[0]).toMatch(/^trace-records-\d{4}-\d{2}-\d{2}\.csv$/);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:traces");
});

it("shows refresh errors, loading/offline status, and blocks invalid trace creation", async () => {
  const { state, client, rerender, reload } = setup([], [{ ...harvest, child_type_id: null }]);
  expect((screen.getByRole("button", { name: /Create instance/ }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText(/Set what Field contains in Object Data/)).toBeTruthy();
  useData.mockReturnValue({ ...state, error: "JWT expired", loading: true, live: false });
  rerender(<TraceDataLive client={client} />);
  expect(screen.getByRole("alert").textContent).toBe("JWT expired");
  expect(screen.getByText("Loading traces…")).toBeTruthy();
  useData.mockReturnValue({ ...state, live: false });
  rerender(<TraceDataLive client={client} />);
  expect(screen.getByText(/Not live/)).toBeTruthy();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Refresh" })));
  expect(reload).toHaveBeenCalledTimes(1);
});

it("keeps existing untyped links uncategorized and supports cancellation", () => {
  setup([traceEvent({ trace_type_id: null })], []);
  expect(screen.getByRole("button", { name: "Uncategorized" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Harvest" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Actions for Uncategorized/ }));
  fireEvent.click(screen.getByRole("button", { name: "Details" }));
  expect(screen.getByText("Uncategorized instance")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Close details" }));
  fireEvent.click(screen.getByRole("button", { name: /Add Trace/ }));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("form")).toBeNull();
});
