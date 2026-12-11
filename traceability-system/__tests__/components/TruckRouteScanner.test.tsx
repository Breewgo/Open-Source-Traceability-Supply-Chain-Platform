/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import TruckRouteScanner from "@/components/TruckRouteScanner";
import { memoryQueue } from "../helpers/memoryQueue";
import type { SupabaseClient } from "@supabase/supabase-js";

let mockCode = "";
jest.mock("next/dynamic", () => () => function FakeScanner({ onScan }: { onScan: (value: string) => void }) {
  return <button type="button" onClick={() => onScan(mockCode)}>fake camera</button>;
});

const TRUCK_A = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const TRUCK_B = "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff";
const BIN = "00000000-0000-0000-0000-0000000b1001";
const ROUTE_ITEM = "cccccccc-dddd-4eee-8fff-000000000001";
const originalFetch = global.fetch;

jest.mock("@/lib/routeItems", () => ({
  fetchRouteItems: jest.fn(async () => {
    const sessionId = window.sessionStorage.getItem("trace-route-session:co-1:user-1");
    const session = sessionId
      ? { id: sessionId, startedAt: "2026-10-22T20:00:00Z", finalizedAt: null, createdBy: "user-1" }
      : null;
    return [{ id: "cccccccc-dddd-4eee-8fff-000000000001", name: "Shipment A", createdAt: "2026-10-22T20:00:00Z", session }];
  }),
  fetchRouteShipment: jest.fn(async () => ({
    routeItem: { id: "cccccccc-dddd-4eee-8fff-000000000001", name: "Shipment A" },
    session: null,
    stops: [],
  })),
}));

function truckClient(typeName = "Truck", includeSecondAddress = false) {
  const data = new Map([
    [TRUCK_A, {
      receiving_gate: { name: "UC Merced", street: "5200 N Lake Rd", city: "Merced" },
      ...(includeSecondAddress ? { overnight: { postal: "95340" } } : {}),
    }],
    [TRUCK_B, { receiving_gate: { name: "UCSC", street: "1156 High St", city: "Santa Cruz" } }],
  ]);
  const definitions = [{ key: "receiving_gate", label: "Primary receiving gate" }, { key: "overnight", label: "Overnight parking" }];
  const client = {
    auth: {
      getSession: async () => ({ data: { session: { access_token: "access-token" } }, error: null }),
    },
    from(table: string) {
      return {
        select() {
          return {
            eq(_column: string, value: string) {
              if (table === "items") {
                return { single: async () => ({ data: { data: data.get(value), item_type_id: "truck-type" }, error: null }) };
              }
              if (table === "item_types") {
                return { single: async () => ({ data: { name: typeName }, error: null }) };
              }
              return {
                eq(column: string, fieldType: string) {
                  expect([table, column, fieldType]).toEqual(["field_definitions", "field_type", "address"]);
                  return { order: async () => ({ data: definitions, error: null }) };
                },
              };
            },
          };
        },
      };
    },
  };
  return client as unknown as SupabaseClient;
}

function showToCamera(value: string) {
  mockCode = value;
  fireEvent.click(screen.getByRole("button", { name: "fake camera" }));
}

async function chooseRouteItem() {
  const select = await screen.findByLabelText("Route item");
  await screen.findByRole("option", { name: "Shipment A · Not started" });
  fireEvent.change(select, { target: { value: ROUTE_ITEM } });
}

afterEach(() => {
  window.sessionStorage.clear();
  global.fetch = originalFetch;
  jest.restoreAllMocks();
});

beforeEach(() => {
  global.fetch = jest.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    if (typeof init?.body !== "string") throw new Error("Expected a JSON geocoding request.");
    const { truckItemId, addressKey } = JSON.parse(init.body);
    const label = addressKey === "overnight" ? "Overnight parking" : truckItemId === TRUCK_A ? "UC Merced" : "UCSC";
    return { ok: true, json: async () => ({ latitude: 37.36, longitude: -120.42, label }) } as Response;
  });
});

it("accepts a normalized truck type and records locations and scans through route finalization", async () => {
  const queue = memoryQueue();
  const onQueued = jest.fn();
  render(
    <TruckRouteScanner active client={truckClient(" tRuCk ")} userId="user-1" companyId="co-1"
      queue={queue} pendingCount={0} online onQueued={onQueued} onBack={jest.fn()} />
  );

  await chooseRouteItem();
  fireEvent.click(screen.getByRole("button", { name: "Start shipment" }));
  await act(async () => showToCamera(TRUCK_A));
  await act(async () => showToCamera(BIN));
  fireEvent.click(screen.getByRole("button", { name: "Add truck location" }));
  await act(async () => showToCamera(TRUCK_B));
  await act(async () => showToCamera(BIN));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Finalize shipment" })));

  const routes = await queue.listRouteSessions();
  const trips = await queue.listTrips();
  const stops = await queue.listStops();
  const scans = await queue.list();
  expect(routes).toHaveLength(1);
  expect(routes[0].finalized_at).not.toBeNull();
  expect(trips).toHaveLength(2);
  expect(trips[0].route_session_id).toBe(trips[1].route_session_id);
  expect(stops.map((stop) => stop.label)).toEqual(["UC Merced", "UCSC"]);
  expect(stops.map((stop) => [stop.latitude, stop.longitude])).toEqual([
    [37.36, -120.42],
    [37.36, -120.42],
  ]);
  expect(global.fetch).toHaveBeenCalledWith(
    "/api/trace/coordinates",
    expect.objectContaining({
      method: "POST",
      headers: expect.objectContaining({ Authorization: "Bearer access-token" }),
      body: JSON.stringify({ truckItemId: TRUCK_A, addressKey: "receiving_gate" }),
    })
  );
  expect(scans).toHaveLength(2);
  expect(scans[0].trip_stop_id).not.toBe(scans[1].trip_stop_id);
  expect(onQueued).toHaveBeenCalled();
});

it("asks which populated address to use and records only the one the employee chooses", async () => {
  const queue = memoryQueue();
  render(<TruckRouteScanner active client={truckClient("Truck", true)} userId="user-1" companyId="co-1"
    queue={queue} pendingCount={0} online onQueued={jest.fn()} onBack={jest.fn()} />);
  await chooseRouteItem();
  fireEvent.click(screen.getByRole("button", { name: "Start shipment" }));
  await act(async () => showToCamera(TRUCK_A));
  expect(screen.getByRole("group", { name: "Choose a stop address" })).toBeTruthy();
  expect(await queue.listStops()).toEqual([]);
  expect(global.fetch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Cancel address selection" }));
  expect(screen.queryByRole("group", { name: "Choose a stop address" })).toBeNull();
  expect(await queue.listStops()).toEqual([]);

  fireEvent.click(screen.getByRole("button", { name: "Start shipment" }));
  await act(async () => showToCamera(TRUCK_A));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: /Overnight parking/ })));
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(global.fetch).toHaveBeenCalledWith("/api/trace/coordinates", expect.objectContaining({
    body: JSON.stringify({ truckItemId: TRUCK_A, addressKey: "overnight" }),
  }));
  expect(await queue.listStops()).toEqual([
    expect.objectContaining({ label: "Overnight parking", latitude: 37.36, longitude: -120.42 }),
  ]);
  expect(screen.queryByRole("group", { name: "Choose a stop address" })).toBeNull();
});

it("restores the active stop and unsaved scans after the scanner unmounts", async () => {
  const queue = memoryQueue();
  const props = {
    active: true,
    client: truckClient(),
    userId: "user-1",
    companyId: "co-1",
    queue,
    pendingCount: 0,
    online: true,
    onQueued: jest.fn(),
    onBack: jest.fn(),
  };
  const scanner = render(<TruckRouteScanner {...props} />);

  await chooseRouteItem();
  fireEvent.click(screen.getByRole("button", { name: "Start shipment" }));
  await act(async () => showToCamera(TRUCK_A));
  await waitFor(() => expect(screen.getByText("Current location · UC Merced")).toBeTruthy());
  await act(async () => showToCamera(BIN));
  await waitFor(() => expect(screen.getByText("1 Scan")).toBeTruthy());
  scanner.unmount();

  render(<TruckRouteScanner {...props} />);

  await waitFor(() => expect(screen.getByText("Current location · UC Merced")).toBeTruthy());
  expect(screen.getByText("1 Scan")).toBeTruthy();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Finalize shipment" })));

  const scans = await queue.list();
  expect(scans).toHaveLength(1);
  expect(scans[0].item_id).toBe(BIN);
});

it("keeps a bad truck QR in truck-selection mode and displays its error", async () => {
  const queue = memoryQueue();
  render(
    <TruckRouteScanner active client={truckClient("Bin")} userId="user-1" companyId="co-1"
      queue={queue} pendingCount={0} online onQueued={jest.fn()} onBack={jest.fn()} />
  );

  await chooseRouteItem();
  fireEvent.click(screen.getByRole("button", { name: "Start shipment" }));
  await act(async () => showToCamera(TRUCK_A));
  expect(screen.getByRole("alert").textContent).toMatch(/does not belong to a truck/);
  await act(async () => showToCamera(TRUCK_A));
  expect(screen.getByRole("alert").textContent).toMatch(/does not belong to a truck/);
  expect(await queue.listTrips()).toHaveLength(0);
});

it("keeps a named, timestamped stop when geocoding fails", async () => {
  const queue = memoryQueue();
  global.fetch = jest.fn().mockRejectedValue(new Error("network unavailable")) as typeof fetch;
  const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
  render(
    <TruckRouteScanner active client={truckClient()} userId="user-1" companyId="co-1"
      queue={queue} pendingCount={0} online onQueued={jest.fn()} onBack={jest.fn()} />
  );

  await chooseRouteItem();
  fireEvent.click(screen.getByRole("button", { name: "Start shipment" }));
  await act(async () => showToCamera(TRUCK_A));

  const [stop] = await queue.listStops();
  expect(stop).toMatchObject({
    label: "UC Merced",
    latitude: null,
    longitude: null,
    recorded_at: expect.any(String),
  });
  expect(screen.getByRole("status").textContent).toMatch(/name and time are saved/);
  expect(consoleError).toHaveBeenCalledWith(
    "Could not save truck stop coordinates at scan time.",
    expect.any(Error)
  );
});
