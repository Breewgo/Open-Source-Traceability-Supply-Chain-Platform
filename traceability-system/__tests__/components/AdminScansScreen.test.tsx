/**
 * @jest-environment jsdom
 */
import "../helpers/jsdomGlobals";
import { act, fireEvent, render, screen } from "@testing-library/react";
import AdminScansScreen from "@/components/AdminScansScreen";
import { fakeScansClient, scanRow } from "../helpers/fakeScansClient";

it("lists recent scans with the scanner and a link to the consumer view", async () => {
  const client = fakeScansClient({ rows: [scanRow("s1")] });
  render(<AdminScansScreen client={client} />);

  expect(await screen.findByText("Bin 0b1001")).toBeTruthy();
  expect(screen.getByText(/Scanned by Demo Employee/)).toBeTruthy();
  expect(screen.getByText("Consumer view").closest("a")!.getAttribute("href")).toBe(
    "/trace/00000000-0000-0000-0000-0000000b1001"
  );
  expect(screen.getByText(/Live/)).toBeTruthy();
});

it("shows a new scan when Realtime reports an insert", async () => {
  const client = fakeScansClient({ rows: [] });
  render(<AdminScansScreen client={client} />);
  await screen.findByText("No scans yet.");

  client.fake.rows = [scanRow("s2", { item_id: "11111111-2222-4333-8444-555555abcdef" })];
  await act(async () => client.fake.emitInsert({ id: "s2" }));

  expect(await screen.findByText("Bin abcdef")).toBeTruthy();
});

it("notes a scan that synced later than it was scanned (offline)", async () => {
  const client = fakeScansClient({
    rows: [scanRow("s1", { scanned_at: "2026-10-22T20:00:00Z", received_at: "2026-10-22T21:30:00Z" })],
  });
  render(<AdminScansScreen client={client} />);
  expect(await screen.findByText(/synced/)).toBeTruthy();
});

it("refreshes on demand and shows errors", async () => {
  const client = fakeScansClient({ rows: [] });
  render(<AdminScansScreen client={client} />);
  await screen.findByText("No scans yet.");

  client.fake.error = { message: "JWT expired" };
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Refresh" })));
  expect(await screen.findByText("JWT expired")).toBeTruthy();
});

it("leaves the Realtime channel when the page closes", async () => {
  const client = fakeScansClient();
  const { unmount } = render(<AdminScansScreen client={client} />);
  await screen.findByText("No scans yet.");
  unmount();
  expect(client.fake.removed).toEqual(client.fake.channels);
});

it("prints the QR code of a scanned item", async () => {
  const client = fakeScansClient({ rows: [scanRow("s1")] });
  let printed: { src: string; text: string } | null = null;
  const print = jest.spyOn(window, "print").mockImplementation(() => {
    const sheet = screen.getByRole("region", { name: "Label to print" });
    printed = { src: sheet.querySelector("img")!.getAttribute("src")!, text: sheet.textContent! };
  });
  render(<AdminScansScreen client={client} origin="https://trace.example" />);

  const button = await screen.findByRole("button", { name: "Print QR code for Bin 0b1001" });
  await act(async () => fireEvent.click(button));
  expect(print).toHaveBeenCalledTimes(1);
  expect(printed!.src).toMatch(/^data:image\/svg\+xml/);
  expect(printed!.text).toContain("Bin 0b1001");
  expect(printed!.text).toContain("00000000-0000-0000-0000-0000000b1001");
  // Some mobile browsers return from print() before printing, so the label
  // stays until the browser says printing is over.
  expect(screen.getByRole("region", { name: "Label to print" }).textContent).toContain("Bin 0b1001");
  await act(async () => window.dispatchEvent(new Event("afterprint")));
  expect(screen.getByRole("region", { name: "Label to print" }).textContent).toBe("");
  print.mockRestore();
});

it("shows an error if printing fails", async () => {
  const print = jest.spyOn(window, "print").mockImplementation(() => {
    throw new Error("Printing is blocked");
  });
  render(<AdminScansScreen client={fakeScansClient({ rows: [scanRow("s1")] })} />);
  const button = await screen.findByRole("button", { name: /Print QR code/ });
  await act(async () => fireEvent.click(button));
  expect(screen.getByText("Printing is blocked")).toBeTruthy();
  expect(screen.getByRole("region", { name: "Label to print" }).textContent).toBe("");
  print.mockRestore();
});

it("goes back to Management", async () => {
  const onBack = jest.fn();
  render(<AdminScansScreen client={fakeScansClient({ rows: [] })} onBack={onBack} />);
  await screen.findByText("No scans yet.");
  fireEvent.click(screen.getByRole("button", { name: "Back to Management" }));
  expect(onBack).toHaveBeenCalled();
});
