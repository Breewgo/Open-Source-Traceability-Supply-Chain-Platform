/** @jest-environment jsdom */
import "../helpers/jsdomGlobals";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { SupabaseClient } from "@supabase/supabase-js";
import TraceDataLive, { routesCsv } from "@/components/TraceDataLive";
import { useTraceData } from "@/lib/useTraceData";
import { fetchObjectRecords } from "@/lib/objectRecords";
import { qrSvgDataUrl } from "@/lib/qrImage";
import { CHILD_ID, PARENT_ID, PARENT_TYPE, childType, harvest, parentType, traceEvent } from "../helpers/traceFixtures";
import type { TraceEvent, TraceType } from "@/lib/traceData";
import type { RecentRoute } from "@/lib/recentRoutes";

const mockPush = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("@/lib/useTraceData", () => ({ useTraceData: jest.fn() }));
jest.mock("@/lib/objectRecords", () => ({ ...jest.requireActual("@/lib/objectRecords"), fetchObjectRecords: jest.fn() }));
jest.mock("@/lib/qrImage", () => ({ qrSvgDataUrl: jest.fn() }));
const useData = jest.mocked(useTraceData);

const routeId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeee12345678";
const route: RecentRoute = {
  id: routeId,
  finalizedAt: "2026-10-22T21:00:00Z",
  createdBy: "employee-1",
  createdByName: "Ana",
};

function setupClient(routes: RecentRoute[] = []) {
  const query = {} as {
    select: jest.Mock;
    not: jest.Mock;
    order: jest.Mock;
    limit: jest.Mock;
  };
  query.select = jest.fn(() => query);
  query.not = jest.fn(() => query);
  query.order = jest.fn(() => query);
  query.limit = jest.fn(async () => ({ data: routes.map((item) => ({
      id: item.id,
      finalized_at: item.finalizedAt,
      created_by: item.createdBy,
      creator: { full_name: item.createdByName },
    })), error: null }));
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
  routes: RecentRoute[] = []) {
  const { client, rpc, query, channel } = setupClient(routes);
  const reload = jest.fn().mockResolvedValue(undefined);
  const state = { data: { client, types, events, itemTypes: [parentType, childType], locations: [] },
    error: "", loading: false, live: true, reload };
  useData.mockReturnValue(state);
  const rendered = render(<TraceDataLive client={client} origin="https://farm.example" />);
  return { ...rendered, state, client, rpc, reload, query, channel };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockPush.mockReset();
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
  fireEvent.click(screen.getByRole("button", { name: /Details for Harvest/ }));
  const details = screen.getByRole("region", { name: "Trace details" });
  expect(within(details).getByText(traceEvent().link_id)).toBeTruthy();
  expect(within(details).getByRole("link", { name: `Bin ${CHILD_ID}` }).getAttribute("href")).toBe(`/trace/${CHILD_ID}`);
  fireEvent.click(within(details).getByRole("button", { name: "Close details" }));
  expect(screen.queryByRole("region", { name: "Trace details" })).toBeNull();
});

it("adds a named trace through the real data helper then refreshes", async () => {
  const { rpc, reload } = setup([], []);
  fireEvent.click(screen.getByRole("button", { name: /Add Trace/ }));
  fireEvent.change(screen.getByLabelText("Trace name"), { target: { value: "Harvest" } });
  fireEvent.change(screen.getByLabelText("Parent item type"), { target: { value: PARENT_TYPE } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save trace" })));
  expect(rpc).toHaveBeenCalledWith("create_trace_type", {
    p_id: expect.any(String), p_name: "Harvest", p_parent_type_id: PARENT_TYPE,
  });
  expect(screen.getByRole("status").textContent).toBe("Trace added.");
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
  expect(screen.getByRole("alert").textContent).toBe("This trace has instances and cannot be removed.");
  expect(rpc).not.toHaveBeenCalled();
  useData.mockReturnValue({ ...state, data: { ...state.data, types: [harvest], events: [] } });
  rerender(<TraceDataLive client={client} />);
  fireEvent.click(screen.getByRole("button", { name: /Remove Trace/ }));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(rpc).not.toHaveBeenCalled();
});

it("creates an instance through the transactional typed-link helper", async () => {
  const { rpc, reload } = setup([]);
  rpc.mockResolvedValue({ data: traceEvent(), error: null });
  fireEvent.click(screen.getByRole("button", { name: /Create instance/ }));
  fireEvent.click(await screen.findByRole("radio", { name: `Field ${PARENT_ID}` }));
  fireEvent.click(await screen.findByRole("checkbox", { name: `Bin ${CHILD_ID}` }));
  fireEvent.change(screen.getByLabelText("Notes (optional)"), { target: { value: "Admin input" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save instance" })));
  expect(rpc).toHaveBeenCalledWith("create_trace_link", {
    p_trace_type_id: harvest.id, p_link_id: expect.any(String), p_parent_item_id: PARENT_ID,
    p_child_item_ids: [CHILD_ID], p_location_id: null, p_details: { note: "Admin input" }, p_linked_at: expect.any(String),
  });
  expect(screen.getByRole("status").textContent).toBe("Trace instance created.");
  expect(reload).toHaveBeenCalledTimes(1);
});

it("prints each selected child once using its item consumer URL", async () => {
  setup([traceEvent(), traceEvent({ link_id: "second" })]);
  fireEvent.click(screen.getByRole("checkbox", { name: "Select all records on this page" }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Print QR" })));
  expect(qrSvgDataUrl).toHaveBeenCalledTimes(1);
  expect(qrSvgDataUrl).toHaveBeenCalledWith(`https://farm.example/trace/${CHILD_ID}`);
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
  expect(screen.getByText(/Configure a child type for Field/)).toBeTruthy();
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
  fireEvent.click(screen.getByRole("button", { name: /Details for Uncategorized/ }));
  expect(screen.getByText("Uncategorized instance")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Close details" }));
  fireEvent.click(screen.getByRole("button", { name: /Add Trace/ }));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("form")).toBeNull();
});

it("lists only finalized routes in Shipping and opens the route trace", async () => {
  const { query } = setup([], [harvest], [route]);
  fireEvent.click(screen.getByRole("button", { name: "Shipping" }));
  const row = (await screen.findByText("12345678")).closest("tr")!;
  expect(within(row).getByText("Ana")).toBeTruthy();
  expect(query.not).toHaveBeenCalledWith("finalized_at", "is", null);
  expect(query.order).toHaveBeenCalledWith("finalized_at", { ascending: false });
  expect(query.limit).toHaveBeenCalledWith(200);
  fireEvent.click(within(row).getByRole("button", { name: `Actions for Shipping ${routeId}` }));
  expect(mockPush).toHaveBeenCalledWith(`/trace/route/${routeId}`);
});

it("exports selected Shipping route rows and protects spreadsheet formulas", async () => {
  const blobs: Blob[] = [];
  URL.createObjectURL = jest.fn((blob: Blob) => (blobs.push(blob), "blob:routes"));
  URL.revokeObjectURL = jest.fn();
  const names: string[] = [];
  jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download); });
  setup([], [harvest], [route]);
  fireEvent.click(screen.getByRole("button", { name: "Shipping" }));
  await screen.findByText("12345678");
  fireEvent.click(screen.getByRole("checkbox", { name: `Select Shipping ${routeId}` }));
  fireEvent.click(screen.getByRole("button", { name: "Export" }));
  expect(names[0]).toMatch(/^shipping-routes-\d{4}-\d{2}-\d{2}\.csv$/);
  expect(blobs).toHaveLength(1);
  expect(routesCsv([{ ...route, createdByName: "=HYPERLINK(\"x\")" }])).toContain(`"'=HYPERLINK(""x"")"`);
});
