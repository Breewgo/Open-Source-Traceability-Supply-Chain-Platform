/**
 * @jest-environment jsdom
 */
import "../helpers/jsdomGlobals";
import "fake-indexeddb/auto";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import QRView from "@/app/employee/QRView";
import { clearTraces } from "../../lib/database.js";
import { linkQueueFor } from "@/lib/linkQueue";
import { CHILD_ID, PARENT_ID, harvest } from "../helpers/traceFixtures";
import { fakeLinkScannerClient, SECOND_BIN, SCAN_TRUCK, truckTrace } from "../helpers/fakeLinkScannerClient";
import { scope } from "../helpers/traceScanFixtures";

let mockCode = "";
jest.mock("next/dynamic", () => () => function FakeScanner({ onScan }: { onScan: (value: string) => void }) {
  return <button onClick={() => onScan(mockCode)}>fake camera</button>;
});

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});

beforeEach(() => clearTraces());
afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
});

async function setup(online = true) {
  const client = fakeLinkScannerClient();
  const queue = linkQueueFor(scope.userId, scope.companyId);
  const onQueued = jest.fn();
  const view = render(<QRView client={client} queue={queue} online={online} pendingCount={0} onQueued={onQueued} />);
  if (online) {
    await screen.findByRole("button", { name: "Scan Field" });
    await waitFor(() => expect((screen.getByRole("button", { name: "Scan Field" }) as HTMLButtonElement).disabled).toBe(false));
  }
  return { ...view, client, queue, onQueued };
}

async function scan(code: string) {
  mockCode = code;
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "fake camera" })));
  await waitFor(() => expect(screen.queryByText(/Checking \d+ QR code/)).toBeNull());
}

async function batch() {
  await scan(PARENT_ID);
  await scan(CHILD_ID);
  await scan(SECOND_BIN);
}

it("lists saved trace types and links one parent to many continuously scanned children", async () => {
  const { client } = await setup();
  expect(screen.getByRole("option", { name: "Harvest" })).toBeTruthy();
  expect(screen.getByRole("option", { name: "Truck loading" })).toBeTruthy();
  expect(screen.getByText("Expecting Field scan")).toBeTruthy();
  await scan(CHILD_ID);
  expect(screen.getByRole("alert").textContent).toBe("Expected a Field QR code.");
  await batch();
  await scan(CHILD_ID);
  const summary = screen.getByRole("region", { name: "Batch summary" });
  expect(within(summary).getByText("2 Bins in this batch")).toBeTruthy();
  expect(summary.compareDocumentPosition(screen.getByRole("table")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.queryByRole("tab", { name: "Summary" })).toBeNull();
  expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(4);
  expect(client.fake.from).not.toHaveBeenCalledWith("scans");
});

it("reviews and confirms one atomic batch with its location and notes", async () => {
  const { queue, onQueued } = await setup();
  await batch();
  fireEvent.click(screen.getByRole("button", { name: "Proceed" }));
  expect(screen.queryByRole("button", { name: "fake camera" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Submit" }));
  const dialog = screen.getByRole("dialog", { name: "Submit Harvest?" });
  fireEvent.change(within(dialog).getByLabelText("Location (optional)"), { target: { value: "location-1" } });
  fireEvent.change(within(dialog).getByLabelText("Notes (optional)"), { target: { value: "Morning batch" } });
  expect(await queue.list()).toEqual([]);
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Confirm submission" })));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const [record] = await queue.list();
  expect(record.batch.link).toMatchObject({
    trace_type_id: harvest.id,
    parent_item_id: PARENT_ID,
    child_item_ids: [CHILD_ID, SECOND_BIN],
    location_id: "location-1",
    details: { note: "Morning batch" },
  });
  expect(onQueued).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("status").textContent).toContain("saved on this device");
});

it("removes wrong children, manually adds damaged labels, and resumes scanning", async () => {
  await setup();
  await batch();
  fireEvent.click(screen.getByRole("button", { name: "Remove Bin 1" }));
  expect(within(screen.getByRole("region", { name: "Batch summary" })).getByText("1 Bin in this batch")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "+ Manual Add" }));
  fireEvent.change(screen.getByLabelText("Bin UUID or trace link"), { target: { value: "invalid" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Add item" })));
  expect(screen.getByRole("alert").textContent).toContain("isn't an item");
  fireEvent.change(screen.getByLabelText("Bin UUID or trace link"), { target: { value: CHILD_ID } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Add item" })));
  await waitFor(() => expect(screen.queryByRole("form", { name: "Add item manually" })).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "Add Bins" }));
  expect(screen.getByRole("button", { name: "fake camera" })).toBeTruthy();
});

it("switches workflows without mixing parents or child collections", async () => {
  await setup();
  await scan(PARENT_ID);
  await scan(CHILD_ID);
  fireEvent.change(screen.getByRole("combobox", { name: "Trace type" }), { target: { value: truckTrace.id } });
  await screen.findByRole("button", { name: "Scan Truck" });
  await waitFor(() => expect((screen.getByRole("button", { name: "Scan Truck" }) as HTMLButtonElement).disabled).toBe(false));
  await scan(SCAN_TRUCK);
  await scan(SECOND_BIN);
  expect(within(screen.getByRole("region", { name: "Batch summary" })).getByText(/Truck ID/)).toBeTruthy();
  fireEvent.change(screen.getByRole("combobox", { name: "Trace type" }), { target: { value: harvest.id } });
  await screen.findByRole("button", { name: "Scan Field" });
  expect(within(screen.getByRole("region", { name: "Batch summary" })).getByText("1 Bin in this batch")).toBeTruthy();
});

it("persists a batch across leaving the QR view and supports offline capture after setup", async () => {
  const { client, queue, onQueued, unmount } = await setup();
  await scan(PARENT_ID);
  unmount();
  render(<QRView client={client} queue={queue} online={false} pendingCount={1} onQueued={onQueued} />);
  await waitFor(() => expect(screen.getByRole("button", { name: "fake camera" })).toBeTruthy());
  await scan(CHILD_ID);
  expect(screen.getByText("Awaiting verification")).toBeTruthy();
  expect(screen.getByText("Offline · 1 batch(es) waiting to sync")).toBeTruthy();
  cleanup();
});

it("preserves all inputs after a failed submission and allows the same batch to retry", async () => {
  const { queue } = await setup();
  const enqueue = jest.spyOn(queue, "enqueue").mockRejectedValueOnce(new Error("Storage full"));
  await batch();
  fireEvent.click(screen.getByRole("button", { name: "Proceed" }));
  fireEvent.click(screen.getByRole("button", { name: "Submit" }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Confirm submission" })));
  expect(within(screen.getByRole("dialog")).getByRole("alert").textContent).toBe("Storage full");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Confirm submission" })));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(enqueue.mock.calls[1]).toEqual(enqueue.mock.calls[0]);
});

it("cancels confirmation without queuing and reports a blocking server conflict", async () => {
  const { queue, client, rerender, onQueued } = await setup();
  await batch();
  fireEvent.click(screen.getByRole("button", { name: "Proceed" }));
  fireEvent.click(screen.getByRole("button", { name: "Submit" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
  expect(await queue.list()).toEqual([]);
  rerender(<QRView client={client} queue={queue} pendingCount={1} online onQueued={onQueued} syncError="Bin is already linked to Truck A." />);
  expect(screen.getByRole("alert").textContent).toBe("Bin is already linked to Truck A.");
});

it("vibrates when a scan is added, and differently when it's rejected", async () => {
  const vibrate = jest.fn(() => true);
  Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
  try {
    await setup();
    await scan(PARENT_ID);
    await scan(CHILD_ID);
    mockCode = "not-a-code";
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "fake camera" })));
    await waitFor(() => expect(vibrate.mock.calls).toEqual([[[70]], [[70]], [[250]]])); // queued one after another
  } finally {
    delete (navigator as unknown as { vibrate?: unknown }).vibrate;
  }
});

it("buzzes once for a code the camera keeps seeing", async () => {
  const vibrate = jest.fn(() => true);
  Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
  try {
    await setup();
    await scan(PARENT_ID);
    await scan(CHILD_ID);
    await scan(CHILD_ID);
    await scan(CHILD_ID);
    await waitFor(() => expect(vibrate).toHaveBeenCalledTimes(2));
    await new Promise((resolve) => setTimeout(resolve, 400)); // nothing else queued
    expect(vibrate.mock.calls).toEqual([[[70]], [[70]]]);
  } finally {
    delete (navigator as unknown as { vibrate?: unknown }).vibrate;
  }
});

it("doesn't buzz 'already added' when Add is tapped again with the item still in view", async () => {
  const vibrate = jest.fn(() => true);
  Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
  try {
    await setup();
    await scan(PARENT_ID);
    await scan(CHILD_ID);
    await waitFor(() => expect(vibrate).toHaveBeenCalledTimes(2)); // saved and felt
    fireEvent.click(screen.getByRole("button", { name: /^Add / })); // already adding: same mode
    await scan(CHILD_ID);
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(vibrate.mock.calls).toEqual([[[70]], [[70]]]);
  } finally {
    delete (navigator as unknown as { vibrate?: unknown }).vibrate;
  }
});
