/**
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import QRView from "@/app/employee/QRView";
import { memoryQueue } from "../helpers/memoryQueue";

// The camera can't run in tests: stand in for ExpoQRScanner with a button that
// "scans" whatever code the test puts in window.__nextCode.
jest.mock("next/dynamic", () => () =>
  function FakeScanner({ onScan }: { onScan: (v: string) => void }) {
    return (
      <button type="button" onClick={() => onScan((window as unknown as { __nextCode: string }).__nextCode)}>
        fake camera
      </button>
    );
  }
);
jest.mock("@/lib/supabase", () => {
  const state = {
    itemTypeName: "Truck",
    truckData: { location: "Demo Farm", street: "1 Main St", city: "Merced" } as Record<string, unknown>,
    fields: [] as { key: string; label: string }[],
  };
  return {
    setMockItemTypeName: (name: string) => {
      state.itemTypeName = name;
    },
    setMockTruckData: (data: Record<string, unknown>, fields: { key: string; label: string }[] = []) => {
      state.truckData = data;
      state.fields = fields;
    },
    supabase: {
      from: (table: string) => ({
        select: () => ({
          eq: () => table === "field_definitions"
            ? Promise.resolve({ data: state.fields, error: null })
            : {
                single: async () => ({
                  data: table === "items"
                    ? { data: state.truckData, item_type_id: "type-1" }
                    : { name: state.itemTypeName },
                  error: null,
                }),
              },
        }),
      }),
    },
  };
});

const BIN_A = "00000000-0000-0000-0000-0000000b1001";
const BIN_B = "11111111-2222-4333-8444-5555550b2002";
const TRUCK = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

afterEach(() => {
  window.sessionStorage.clear();
  const mock = jest.requireMock("@/lib/supabase") as {
    setMockItemTypeName: (name: string) => void;
    setMockTruckData: (data: Record<string, unknown>, fields?: { key: string; label: string }[]) => void;
  };
  mock.setMockItemTypeName("Truck");
  mock.setMockTruckData({ location: "Demo Farm", street: "1 Main St", city: "Merced" });
});

function showToCamera(code: string) {
  (window as unknown as { __nextCode: string }).__nextCode = code;
  fireEvent.click(screen.getByRole("button", { name: "fake camera" }));
}

function renderView() {
  const queue = memoryQueue();
  const onQueued = jest.fn();
  render(<QRView userId="user-1" companyId="co-1" pendingCount={0} online onQueued={onQueued} queue={queue} />);
  return { queue, onQueued };
}

it("counts a bin once per stop, however many times the camera sees it", () => {
  renderView();
  showToCamera(`https://app.example.com/trace/${BIN_A}`);
  showToCamera(`https://app.example.com/trace/${BIN_A}`);
  showToCamera(`https://app.example.com/trace/${BIN_B}`);
  expect(screen.getByText("2 Scans")).toBeTruthy();
  expect(screen.getByText(/QR code detected · Bin 0b2002/)).toBeTruthy();
});

it("rejects QR codes that aren't ours", () => {
  renderView();
  showToCamera("https://example.com/menu");
  expect(screen.getByRole("alert").textContent).toMatch(/isn't a bin QR code/);
  expect(screen.getByText("0 Scans")).toBeTruthy();
});

it("keeps truck validation errors visible and does not treat the bad QR as a bin", async () => {
  (jest.requireMock("@/lib/supabase") as { setMockItemTypeName: (name: string) => void })
    .setMockItemTypeName("Bin");
  const { queue } = renderView();

  fireEvent.click(screen.getByRole("button", { name: "Start route" }));
  await act(async () => showToCamera(TRUCK));
  expect(screen.getByRole("alert").textContent).toMatch(/does not belong to a truck/);

  await act(async () => showToCamera(TRUCK));
  expect(screen.getByRole("alert").textContent).toMatch(/does not belong to a truck/);
  expect(await queue.list()).toHaveLength(0);
  expect(await queue.listTrips()).toHaveLength(0);

  fireEvent.click(screen.getByRole("button", { name: "Cancel truck scan" }));
  expect(screen.getByRole("alert").textContent).toMatch(/does not belong to a truck/);
});

it("Proceed saves every bin on the device, clears the list and asks for a sync", async () => {
  const { queue, onQueued } = renderView();
  showToCamera(`https://app.example.com/trace/${BIN_A}`);
  showToCamera(BIN_B);

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Proceed" })));

  const saved = await queue.list();
  expect(saved.map((s) => s.item_id).sort()).toEqual([BIN_A, BIN_B].sort());
  expect(saved[0]).toMatchObject({ scanned_by: "user-1", company_id: "co-1" });
  expect(onQueued).toHaveBeenCalledTimes(1);
  expect(screen.getByText("2 scans saved on this device.")).toBeTruthy();
  expect(screen.getByText("0 Scans")).toBeTruthy();
});

it("Proceed is disabled until something is scanned", () => {
  renderView();
  expect((screen.getByRole("button", { name: "Proceed" }) as HTMLButtonElement).disabled).toBe(true);
});

it("adds a bin typed by hand when the label won't scan", () => {
  renderView();
  fireEvent.click(screen.getByRole("button", { name: "Enter bin ID manually" }));
  fireEvent.change(screen.getByLabelText("Bin ID or trace link"), { target: { value: BIN_A.toUpperCase() } });
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  expect(screen.getByText("1 Scan")).toBeTruthy();
  expect((screen.getByLabelText("Bin ID or trace link") as HTMLInputElement).value).toBe("");
});

it("shows a save error if the device storage fails", async () => {
  const queue = memoryQueue();
  queue.enqueue = () => Promise.reject(new Error("QuotaExceededError"));
  render(<QRView userId="u" companyId="c" pendingCount={0} online onQueued={jest.fn()} queue={queue} />);
  showToCamera(BIN_A);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Proceed" })));
  expect(screen.getByRole("alert").textContent).toMatch(/QuotaExceededError/);
});

it("shows whether scans are still waiting to sync", () => {
  render(<QRView userId="u" companyId="c" pendingCount={3} online={false} onQueued={jest.fn()} queue={memoryQueue()} />);
  expect(screen.getByText("Offline · 3 waiting to sync")).toBeTruthy();
});

it("records when each bin was scanned, not when Proceed was pressed", async () => {
  jest.useFakeTimers({ now: new Date("2026-10-28T15:00:00Z"), doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] });
  try {
    const { queue } = renderView();
    showToCamera(BIN_A);
    jest.setSystemTime(new Date("2026-10-28T15:20:00Z"));
    showToCamera(BIN_B);
    jest.setSystemTime(new Date("2026-10-28T16:00:00Z"));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Proceed" })));
    const byItem = Object.fromEntries((await queue.list()).map((s) => [s.item_id, s.scanned_at]));
    expect(byItem).toEqual({ [BIN_A]: "2026-10-28T15:00:00.000Z", [BIN_B]: "2026-10-28T15:20:00.000Z" });
  } finally {
    jest.useRealTimers();
  }
});

it("uses the scanned truck's saved location and links bins without device GPS", async () => {
  const getCurrentPosition = jest.fn();
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { getCurrentPosition },
  });
  const { queue } = renderView();

  fireEvent.click(screen.getByRole("button", { name: "Start route" }));
  await act(async () => showToCamera(TRUCK));
  await act(async () => showToCamera(BIN_A));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Proceed" })));

  const [stop] = await queue.listStops();
  const [scan] = await queue.list();
  const [trip] = await queue.listTrips();
  expect(stop).toBeDefined();
  expect(stop.label).toBe("Demo Farm");
  expect(trip.truck_item_id).toBe(TRUCK);
  expect(stop).not.toHaveProperty("latitude");
  expect(stop).not.toHaveProperty("longitude");
  expect(getCurrentPosition).not.toHaveBeenCalled();
  expect(scan.trip_stop_id).toBe(stop.id);
});

it("resolves the location field by its field-definition label", async () => {
  const mock = jest.requireMock("@/lib/supabase") as {
    setMockTruckData: (data: Record<string, unknown>, fields: { key: string; label: string }[]) => void;
  };
  mock.setMockTruckData(
    { site_name: "UC Merced" },
    [{ key: "site_name", label: "Location Name" }]
  );
  const { queue } = renderView();

  fireEvent.click(screen.getByRole("button", { name: "Start route" }));
  await act(async () => showToCamera(TRUCK));

  expect(screen.getByText("Current location · UC Merced")).toBeTruthy();
  expect((await queue.listStops())[0].label).toBe("UC Merced");
});

it("keeps scans of the same item at different stops in one unsent batch", async () => {
  const { queue } = renderView();

  fireEvent.click(screen.getByRole("button", { name: "Start route" }));
  await act(async () => showToCamera(TRUCK));
  await act(async () => showToCamera(BIN_A));
  fireEvent.click(screen.getByRole("button", { name: "Add location" }));
  await act(async () => showToCamera(TRUCK));
  await act(async () => showToCamera(BIN_A));

  expect(screen.getByText("2 Scans")).toBeTruthy();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Proceed" })));

  const scans = await queue.list();
  expect(scans).toHaveLength(2);
  expect(scans.map((scan) => scan.item_id)).toEqual([BIN_A, BIN_A]);
  expect(scans[0].trip_stop_id).not.toBe(scans[1].trip_stop_id);
});

it("groups successive truck trips into a route until the route is finished", async () => {
  const { queue } = renderView();

  fireEvent.click(screen.getByRole("button", { name: "Start route" }));
  await act(async () => showToCamera(TRUCK));
  await act(async () => showToCamera(BIN_A));

  fireEvent.click(screen.getByRole("button", { name: "Add location" }));
  expect((screen.getByRole("button", { name: "Finish route" }) as HTMLButtonElement).disabled).toBe(true);
  await act(async () => showToCamera(TRUCK));
  const [firstTrip, secondTrip] = await queue.listTrips();
  expect(secondTrip.id).not.toBe(firstTrip.id);
  expect(secondTrip.route_session_id).toBe(firstTrip.route_session_id);

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Finish route" })));
  expect((await queue.listRouteSessions())[0].finalized_at).not.toBeNull();
  expect(await queue.list()).toHaveLength(1);

  fireEvent.click(screen.getByRole("button", { name: "Start route" }));
  await act(async () => showToCamera(TRUCK));
  const [, , thirdTrip] = await queue.listTrips();
  expect(thirdTrip.route_session_id).not.toBe(firstTrip.route_session_id);
});

it("keeps the active route session when the QR tab unmounts and remounts", async () => {
  const queue = memoryQueue();
  const props = {
    userId: "user-1",
    companyId: "co-1",
    pendingCount: 0,
    online: true,
    onQueued: jest.fn(),
    queue,
  };
  const firstRender = render(<QRView {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Start route" }));
  await act(async () => showToCamera(TRUCK));
  const [firstTrip] = await queue.listTrips();
  firstRender.unmount();

  render(<QRView {...props} />);
  await act(async () => showToCamera(BIN_A));
  expect(screen.getByRole("alert").textContent).toMatch(/Scan a truck location/);
  expect(await queue.list()).toHaveLength(0);

  fireEvent.click(screen.getByRole("button", { name: "Add location" }));
  await act(async () => showToCamera(TRUCK));
  const [, secondTrip] = await queue.listTrips();

  expect(secondTrip.route_session_id).toBe(firstTrip.route_session_id);
});

it("retrying Proceed after a partial save doesn't duplicate the bins already saved", async () => {
  const queue = memoryQueue();
  const realEnqueue = queue.enqueue;
  let calls = 0;
  queue.enqueue = (scan) => (++calls === 2 ? Promise.reject(new Error("disk full")) : realEnqueue(scan));
  render(<QRView userId="u" companyId="c" pendingCount={0} online onQueued={jest.fn()} queue={queue} />);
  showToCamera(BIN_A);
  showToCamera(BIN_B);

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Proceed" })));
  expect(screen.getByRole("alert").textContent).toMatch(/disk full/);
  expect(screen.getByText("1 Scan")).toBeTruthy(); // A was saved and left the list; B is still waiting
  const [savedA] = await queue.list();

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Proceed" })));
  const all = await queue.list();
  expect(all.map((s) => s.item_id).sort()).toEqual([BIN_A, BIN_B].sort());
  expect(all.find((s) => s.item_id === BIN_A)!.id).toBe(savedA.id);
  expect(screen.getByText("0 Scans")).toBeTruthy();
});

it("keeps a bin that was scanned while Proceed was saving", async () => {
  const queue = memoryQueue();
  const realEnqueue = queue.enqueue;
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  queue.enqueue = async (scan) => (await gate, realEnqueue(scan));
  render(<QRView userId="u" companyId="c" pendingCount={0} online onQueued={jest.fn()} queue={queue} />);
  showToCamera(BIN_A);

  act(() => void fireEvent.click(screen.getByRole("button", { name: "Proceed" })));
  showToCamera(BIN_B); // arrives while the save is still running
  await act(async () => release());

  expect((await queue.list()).map((s) => s.item_id)).toEqual([BIN_A]);
  expect(screen.getByText("1 Scan")).toBeTruthy();
  expect(screen.getByRole("list", { name: "Scanned bins" }).textContent).toBe("Bin 0b2002");
  expect(screen.getByText(/QR code detected · Bin 0b2002/)).toBeTruthy();
});
