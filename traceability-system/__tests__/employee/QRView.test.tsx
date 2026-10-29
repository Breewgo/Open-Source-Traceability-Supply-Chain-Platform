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
