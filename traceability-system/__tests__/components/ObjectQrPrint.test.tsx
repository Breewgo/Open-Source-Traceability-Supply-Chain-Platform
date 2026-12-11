/** @jest-environment jsdom */
import "../helpers/modalDialog";
import { Activity, StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import ObjectQrPrint from "@/components/ObjectQrPrint";
import { qrSvgDataUrl } from "@/lib/qrImage";

jest.mock("@/lib/qrImage", () => ({ qrSvgDataUrl: jest.fn() }));
const qr = jest.mocked(qrSvgDataUrl);
const A = "00000000-0000-0000-0000-000000000001";
const B = "00000000-0000-0000-0000-000000000002";
const imageUrl = "data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E";
const originalDecode = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "decode");
const bin = (id: string, data: Record<string, unknown> = {}) => ({
  id, data, type: { name: "Bin", fields: [{ key: "name", label: "Bin Name" }, { key: "weight", label: "Weight" }] },
});
const printOptions = () => within(screen.getByRole("dialog", { name: "Print QR labels" }));
const printButton = () => printOptions().getByRole("button", { name: "Print" });
const openOptions = () => fireEvent.click(screen.getByRole("button", { name: "Print QR" }));
const confirmPrint = () => act(async () => fireEvent.click(printButton()));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

beforeEach(() => {
  jest.resetAllMocks();
  qr.mockResolvedValue(imageUrl);
  jest.spyOn(window, "print").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
  if (originalDecode) Object.defineProperty(HTMLImageElement.prototype, "decode", originalDecode);
  else Reflect.deleteProperty(HTMLImageElement.prototype, "decode");
});

it("requires selected records and does not generate any unselected labels", () => {
  render(<ObjectQrPrint records={[]} />);
  const button = screen.getByRole("button", { name: "Print QR" });
  expect((button as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(button);
  expect(qr).not.toHaveBeenCalled();
  expect(window.print).not.toHaveBeenCalled();
});

it("prints each selected object once with its consumer URL and only the chosen values", async () => {
  render(<ObjectQrPrint records={[bin(A, { name: "Orchard bin", weight: 0 }), bin(B, { name: "  ", weight: 50 }), bin(A, { name: "Orchard bin", weight: 0 })]}
    origin="https://farm.example/" />);
  openOptions();
  const options = printOptions();
  expect(options.getByRole("checkbox", { name: "Short ID" })).toHaveProperty("checked", false);
  expect(options.getByRole("checkbox", { name: "UUID" })).toHaveProperty("checked", false);
  expect(qr).not.toHaveBeenCalled();
  expect(window.print).not.toHaveBeenCalled();
  fireEvent.click(options.getByRole("checkbox", { name: "Bin Name" }));
  fireEvent.click(options.getByRole("checkbox", { name: "Weight" }));
  await confirmPrint();
  expect(qr.mock.calls).toEqual([
    [`https://farm.example/trace/${A}`], [`https://farm.example/trace/${B}`],
  ]);
  expect(window.print).toHaveBeenCalledTimes(1);
  const sheet = screen.getByRole("region", { name: "Object QR labels" });
  expect(sheet.parentElement).toBe(document.body);
  expect(sheet.querySelectorAll("img")).toHaveLength(2);
  const [firstLabel, secondLabel] = within(sheet).getAllByRole("article");
  expect([...firstLabel.querySelectorAll("dd")].map((field) => field.textContent)).toEqual(["Orchard bin", "0"]);
  expect([...secondLabel.querySelectorAll("dd")].map((field) => field.textContent)).toEqual(["50"]);
  expect(sheet.textContent).not.toContain(A);
  expect(sheet.textContent).not.toContain(B);
  expect(sheet.querySelector("style")!.textContent).toContain("body > :not([data-object-qr-sheet])");
  expect((screen.getByRole("button", { name: "Printing QR labels…" }) as HTMLButtonElement).disabled).toBe(true);
  act(() => window.dispatchEvent(new Event("afterprint")));
  expect(screen.queryByRole("region", { name: "Object QR labels" })).toBeNull();
  expect(screen.queryByRole("dialog", { name: "Print QR labels" })).toBeNull();
  expect((screen.getByRole("button", { name: "Print QR" }) as HTMLButtonElement).disabled).toBe(false);
});

it("includes built-in fields only when checked and supports printing the QR alone", async () => {
  const created_at = "2026-10-01T18:00:00Z";
  render(<ObjectQrPrint records={[{ ...bin(A, { name: "Orchard bin" }), created_at }]} />);
  openOptions();
  fireEvent.click(printOptions().getByRole("checkbox", { name: "Short ID" }));
  fireEvent.click(printOptions().getByRole("checkbox", { name: "UUID" }));
  fireEvent.click(printOptions().getByRole("checkbox", { name: "Created" }));
  await confirmPrint();
  const sheet = screen.getByRole("region", { name: "Object QR labels" });
  expect([...sheet.querySelectorAll("dd")].map((field) => field.textContent))
    .toEqual([new Date(created_at).toLocaleString(), A.slice(-8), A]);
  act(() => window.dispatchEvent(new Event("afterprint")));
  openOptions();
  await confirmPrint();
  expect(screen.getByRole("region", { name: "Object QR labels" }).querySelector("dl")).toBeNull();
});

it("formats a selected address on the printed label", async () => {
  render(<ObjectQrPrint records={[{
    id: A, data: { drop_off: { street: "1 Main St", city: "Davis" } },
    type: { name: "Truck", fields: [{ key: "drop_off", label: "Drop-off" }] },
  }]} />);
  openOptions();
  fireEvent.click(printOptions().getByRole("checkbox", { name: "Drop-off" }));
  await confirmPrint();
  expect(within(screen.getByRole("region", { name: "Object QR labels" })).getByText("1 Main St · Davis")).toBeTruthy();
});

it("cancels field selection without printing and resets choices on reopen", () => {
  render(<ObjectQrPrint records={[bin(A)]} />);
  openOptions();
  fireEvent.click(printOptions().getByRole("checkbox", { name: "Bin Name" }));
  fireEvent.click(printOptions().getByRole("button", { name: "Cancel" }));
  expect(window.print).not.toHaveBeenCalled();
  openOptions();
  expect(printOptions().getByRole("checkbox", { name: "Bin Name" })).toHaveProperty("checked", false);
});

it("uses the page origin when no origin override is supplied", async () => {
  render(<ObjectQrPrint records={[bin(A)]} />);
  openOptions();
  await confirmPrint();
  expect(qr).toHaveBeenCalledWith(`${window.location.origin}/trace/${A}`);
});

it("waits for the label images to decode before opening the print dialog", async () => {
  const decoded = deferred<void>();
  const decode = jest.fn(() => decoded.promise);
  Object.defineProperty(HTMLImageElement.prototype, "decode", { configurable: true, value: decode });
  render(<ObjectQrPrint records={[bin(A)]} />);
  openOptions();
  await confirmPrint();
  expect(decode).toHaveBeenCalledTimes(1);
  expect(window.print).not.toHaveBeenCalled();
  await act(async () => decoded.resolve());
  expect(window.print).toHaveBeenCalledTimes(1);
});

it("rejects duplicate clicks even before QR generation finishes", async () => {
  const generated = deferred<string>();
  qr.mockReturnValue(generated.promise);
  render(<ObjectQrPrint records={[bin(A)]} />);
  openOptions();
  const button = printButton();
  await act(async () => { fireEvent.click(button); fireEvent.click(button); });
  expect(qr).toHaveBeenCalledTimes(1);
  await act(async () => generated.resolve(imageUrl));
  expect(window.print).toHaveBeenCalledTimes(1);
});

it("rolls back failed QR generation and permits a successful retry", async () => {
  qr.mockRejectedValueOnce(new Error("QR encoder failed"));
  render(<ObjectQrPrint records={[bin(A)]} />);
  openOptions();
  await confirmPrint();
  expect(screen.getByRole("alert").textContent).toBe("QR encoder failed");
  expect(screen.queryByRole("region", { name: "Object QR labels" })).toBeNull();
  expect(window.print).not.toHaveBeenCalled();
  await confirmPrint();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(window.print).toHaveBeenCalledTimes(1);
});

it("removes an undecodable sheet and lets the user try again", async () => {
  Object.defineProperty(HTMLImageElement.prototype, "decode", {
    configurable: true, value: jest.fn().mockRejectedValue(new Error("Image decode failed")),
  });
  render(<ObjectQrPrint records={[bin(A)]} />);
  openOptions();
  await confirmPrint();
  expect(screen.getByRole("alert").textContent).toBe("Image decode failed");
  expect(screen.queryByRole("region", { name: "Object QR labels" })).toBeNull();
  expect(printButton()).toHaveProperty("disabled", false);
  expect(window.print).not.toHaveBeenCalled();
});

it("recovers from a blocked print dialog, including non-Error rejections", async () => {
  jest.mocked(window.print).mockImplementationOnce(() => { throw "Printing blocked"; });
  render(<ObjectQrPrint records={[bin(A)]} />);
  openOptions();
  await confirmPrint();
  expect(screen.getByRole("alert").textContent).toBe("Printing blocked");
  expect(screen.queryByRole("region", { name: "Object QR labels" })).toBeNull();
  await confirmPrint();
  expect(window.print).toHaveBeenCalledTimes(2);
});

it("cancels a pending encoder when the category is unmounted", async () => {
  const generated = deferred<string>();
  qr.mockReturnValue(generated.promise);
  const { unmount } = render(<ObjectQrPrint records={[bin(A)]} />);
  openOptions();
  fireEvent.click(printButton());
  unmount();
  await act(async () => generated.resolve(imageUrl));
  expect(window.print).not.toHaveBeenCalled();
  expect(screen.queryByRole("region", { name: "Object QR labels" })).toBeNull();
});

it("cancels a pending decode when the category is unmounted", async () => {
  const decoded = deferred<void>();
  Object.defineProperty(HTMLImageElement.prototype, "decode", {
    configurable: true, value: jest.fn(() => decoded.promise),
  });
  const { unmount } = render(<ObjectQrPrint records={[bin(A)]} />);
  openOptions();
  await confirmPrint();
  unmount();
  await act(async () => decoded.resolve());
  expect(window.print).not.toHaveBeenCalled();
});

it("unregisters its print listener and tolerates unrelated afterprint events", async () => {
  const add = jest.spyOn(window, "addEventListener");
  const remove = jest.spyOn(window, "removeEventListener");
  const { unmount } = render(<ObjectQrPrint records={[bin(A)]} />);
  const listener = add.mock.calls.find(([type]) => String(type) === "afterprint")![1];
  act(() => window.dispatchEvent(new Event("afterprint")));
  expect((screen.getByRole("button", { name: "Print QR" }) as HTMLButtonElement).disabled).toBe(false);
  unmount();
  expect(remove).toHaveBeenCalledWith("afterprint", listener);
});

it("works after Strict Mode's setup/cleanup cycle", async () => {
  render(<StrictMode><ObjectQrPrint records={[bin(A)]} /></StrictMode>);
  openOptions();
  await confirmPrint();
  expect(window.print).toHaveBeenCalledTimes(1);
  act(() => window.dispatchEvent(new Event("afterprint")));
  expect(screen.queryByRole("region", { name: "Object QR labels" })).toBeNull();
});

it("removes print-only DOM and resets the action when a cached page is hidden", async () => {
  const { rerender } = render(<Activity mode="visible"><ObjectQrPrint records={[bin(A)]} /></Activity>);
  openOptions();
  await confirmPrint();
  expect(screen.getByRole("region", { name: "Object QR labels" })).toBeTruthy();
  rerender(<Activity mode="hidden"><ObjectQrPrint records={[bin(A)]} /></Activity>);
  expect(document.querySelector("[data-object-qr-sheet]")).toBeNull();
  rerender(<Activity mode="visible"><ObjectQrPrint records={[bin(A)]} /></Activity>);
  expect((screen.getByRole("button", { name: "Print QR" }) as HTMLButtonElement).disabled).toBe(false);
  openOptions();
  await confirmPrint();
  expect(window.print).toHaveBeenCalledTimes(2);
});
