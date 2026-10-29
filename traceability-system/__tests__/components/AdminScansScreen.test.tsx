/**
 * @jest-environment jsdom
 */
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
