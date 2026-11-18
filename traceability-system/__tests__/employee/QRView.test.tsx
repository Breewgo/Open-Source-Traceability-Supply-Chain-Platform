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

const BIN_A = "00000000-0000-0000-0000-0000000b1001";
const BIN_B = "11111111-2222-4333-8444-5555550b2002";
const TRUCK = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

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

it("counts each bin once, however many times the camera sees it", () => {
  renderView();
  showToCamera(`https://app.example.com/trace/${BIN_A}`);
  showToCamera(`https://app.example.com/trace/${BIN_A}`);
  showToCamera(`https://app.example.com/trace/${BIN_B}`);
  expect(screen.getByText("2 Bins")).toBeTruthy();
  expect(screen.getByText(/QR code detected · Bin 0b2002/)).toBeTruthy();
});

it("rejects QR codes that aren't ours", () => {
  renderView();
  showToCamera("https://example.com/menu");
  expect(screen.getByRole("alert").textContent).toMatch(/isn't a bin QR code/);
  expect(screen.getByText("0 Bins")).toBeTruthy();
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
  expect(screen.getByText("0 Bins")).toBeTruthy();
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
  expect(screen.getByText("1 Bin")).toBeTruthy();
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

it("links a bin scan to the active truck stop without reading device GPS", async () => {
  const getCurrentPosition = jest.fn();
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { getCurrentPosition },
  });
  const { queue } = renderView();

  fireEvent.click(screen.getByRole("button", { name: "Start a trip" }));
  await act(async () => showToCamera(TRUCK));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Record stop" })));
  await act(async () => showToCamera(BIN_A));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Proceed" })));

  const [stop] = await queue.listStops();
  const [scan] = await queue.list();
  expect(stop).toBeDefined();
  expect(stop).not.toHaveProperty("latitude");
  expect(stop).not.toHaveProperty("longitude");
  expect(getCurrentPosition).not.toHaveBeenCalled();
  expect(scan.trip_stop_id).toBe(stop.id);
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
  expect(screen.getByText("1 Bin")).toBeTruthy(); // A was saved and left the list; B is still waiting
  const [savedA] = await queue.list();

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Proceed" })));
  const all = await queue.list();
  expect(all.map((s) => s.item_id).sort()).toEqual([BIN_A, BIN_B].sort());
  expect(all.find((s) => s.item_id === BIN_A)!.id).toBe(savedA.id);
  expect(screen.getByText("0 Bins")).toBeTruthy();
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
  expect(screen.getByText("1 Bin")).toBeTruthy();
  expect(screen.getByRole("list", { name: "Scanned bins" }).textContent).toBe("Bin 0b2002");
  expect(screen.getByText(/QR code detected · Bin 0b2002/)).toBeTruthy();
});
