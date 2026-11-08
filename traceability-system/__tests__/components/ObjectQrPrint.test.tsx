/** @jest-environment jsdom */
import { Activity, StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import ObjectQrPrint from "@/components/ObjectQrPrint";
import { qrSvgDataUrl } from "@/lib/qrImage";

jest.mock("@/lib/qrImage", () => ({ qrSvgDataUrl: jest.fn() }));
const qr = jest.mocked(qrSvgDataUrl);
const A = "00000000-0000-0000-0000-000000000001";
const B = "00000000-0000-0000-0000-000000000002";
const imageUrl = "data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E";
const originalDecode = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "decode");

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
  render(<ObjectQrPrint records={[]} name="Bin" />);
  const button = screen.getByRole("button", { name: "Print QR" });
  expect((button as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(button);
  expect(qr).not.toHaveBeenCalled();
  expect(window.print).not.toHaveBeenCalled();
});

it("prints each selected UUID once with its consumer URL and keeps labels until afterprint", async () => {
  render(<ObjectQrPrint records={[{ id: A }, { id: B }, { id: A }]} name="Bin" origin="https://farm.example/" />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Print QR" })));
  expect(qr.mock.calls).toEqual([
    [`https://farm.example/trace/${A}`], [`https://farm.example/trace/${B}`],
  ]);
  expect(window.print).toHaveBeenCalledTimes(1);
  const sheet = screen.getByRole("region", { name: "Object QR labels" });
  expect(sheet.parentElement).toBe(document.body);
  expect(sheet.querySelectorAll("img")).toHaveLength(2);
  expect(sheet.textContent).toContain(A);
  expect(sheet.textContent).toContain(B);
  expect(sheet.querySelector("style")!.textContent).toContain("body > :not([data-object-qr-sheet])");
  expect((screen.getByRole("button", { name: "Printing QR labels…" }) as HTMLButtonElement).disabled).toBe(true);
  act(() => window.dispatchEvent(new Event("afterprint")));
  expect(screen.queryByRole("region", { name: "Object QR labels" })).toBeNull();
  expect((screen.getByRole("button", { name: "Print QR" }) as HTMLButtonElement).disabled).toBe(false);
});

it("uses the page origin when no origin override is supplied", async () => {
  render(<ObjectQrPrint records={[{ id: A }]} name="Bin" />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Print QR" })));
  expect(qr).toHaveBeenCalledWith(`${window.location.origin}/trace/${A}`);
});

it("waits for the label images to decode before opening the print dialog", async () => {
  const decoded = deferred<void>();
  const decode = jest.fn(() => decoded.promise);
  Object.defineProperty(HTMLImageElement.prototype, "decode", { configurable: true, value: decode });
  render(<ObjectQrPrint records={[{ id: A }]} name="Bin" />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Print QR" })));
  expect(decode).toHaveBeenCalledTimes(1);
  expect(window.print).not.toHaveBeenCalled();
  await act(async () => decoded.resolve());
  expect(window.print).toHaveBeenCalledTimes(1);
});

it("rejects duplicate clicks even before QR generation finishes", async () => {
  const generated = deferred<string>();
  qr.mockReturnValue(generated.promise);
  render(<ObjectQrPrint records={[{ id: A }]} name="Bin" />);
  const button = screen.getByRole("button", { name: "Print QR" });
  await act(async () => { fireEvent.click(button); fireEvent.click(button); });
  expect(qr).toHaveBeenCalledTimes(1);
  await act(async () => generated.resolve(imageUrl));
  expect(window.print).toHaveBeenCalledTimes(1);
});

it("rolls back failed QR generation and permits a successful retry", async () => {
  qr.mockRejectedValueOnce(new Error("QR encoder failed"));
  render(<ObjectQrPrint records={[{ id: A }]} name="Bin" />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Print QR" })));
  expect(screen.getByRole("alert").textContent).toBe("QR encoder failed");
  expect(screen.queryByRole("region", { name: "Object QR labels" })).toBeNull();
  expect(window.print).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Print QR" })));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(window.print).toHaveBeenCalledTimes(1);
});

it("removes an undecodable sheet and lets the user try again", async () => {
  Object.defineProperty(HTMLImageElement.prototype, "decode", {
    configurable: true, value: jest.fn().mockRejectedValue(new Error("Image decode failed")),
  });
  render(<ObjectQrPrint records={[{ id: A }]} name="Bin" />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Print QR" })));
  expect(screen.getByRole("alert").textContent).toBe("Image decode failed");
  expect(screen.queryByRole("region", { name: "Object QR labels" })).toBeNull();
  expect((screen.getByRole("button", { name: "Print QR" }) as HTMLButtonElement).disabled).toBe(false);
  expect(window.print).not.toHaveBeenCalled();
});

it("recovers from a blocked print dialog, including non-Error rejections", async () => {
  jest.mocked(window.print).mockImplementationOnce(() => { throw "Printing blocked"; });
  render(<ObjectQrPrint records={[{ id: A }]} name="Bin" />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Print QR" })));
  expect(screen.getByRole("alert").textContent).toBe("Printing blocked");
  expect(screen.queryByRole("region", { name: "Object QR labels" })).toBeNull();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Print QR" })));
  expect(window.print).toHaveBeenCalledTimes(2);
});

it("cancels a pending encoder when the category is unmounted", async () => {
  const generated = deferred<string>();
  qr.mockReturnValue(generated.promise);
  const { unmount } = render(<ObjectQrPrint records={[{ id: A }]} name="Bin" />);
  fireEvent.click(screen.getByRole("button", { name: "Print QR" }));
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
  const { unmount } = render(<ObjectQrPrint records={[{ id: A }]} name="Bin" />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Print QR" })));
  unmount();
  await act(async () => decoded.resolve());
  expect(window.print).not.toHaveBeenCalled();
});

it("unregisters its print listener and tolerates unrelated afterprint events", async () => {
  const add = jest.spyOn(window, "addEventListener");
  const remove = jest.spyOn(window, "removeEventListener");
  const { unmount } = render(<ObjectQrPrint records={[{ id: A }]} name="Bin" />);
  const listener = add.mock.calls.find(([type]) => String(type) === "afterprint")![1];
  act(() => window.dispatchEvent(new Event("afterprint")));
  expect((screen.getByRole("button", { name: "Print QR" }) as HTMLButtonElement).disabled).toBe(false);
  unmount();
  expect(remove).toHaveBeenCalledWith("afterprint", listener);
});

it("works after Strict Mode's setup/cleanup cycle", async () => {
  render(<StrictMode><ObjectQrPrint records={[{ id: A }]} name="Bin" /></StrictMode>);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Print QR" })));
  expect(window.print).toHaveBeenCalledTimes(1);
  act(() => window.dispatchEvent(new Event("afterprint")));
  expect(screen.queryByRole("region", { name: "Object QR labels" })).toBeNull();
});

it("removes print-only DOM and resets the action when a cached page is hidden", async () => {
  const { rerender } = render(<Activity mode="visible"><ObjectQrPrint records={[{ id: A }]} name="Bin" /></Activity>);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Print QR" })));
  expect(screen.getByRole("region", { name: "Object QR labels" })).toBeTruthy();
  rerender(<Activity mode="hidden"><ObjectQrPrint records={[{ id: A }]} name="Bin" /></Activity>);
  expect(document.querySelector("[data-object-qr-sheet]")).toBeNull();
  rerender(<Activity mode="visible"><ObjectQrPrint records={[{ id: A }]} name="Bin" /></Activity>);
  expect((screen.getByRole("button", { name: "Print QR" }) as HTMLButtonElement).disabled).toBe(false);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Print QR" })));
  expect(window.print).toHaveBeenCalledTimes(2);
});
