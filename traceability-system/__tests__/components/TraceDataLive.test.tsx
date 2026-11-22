/**
 * @jest-environment jsdom
 */
import "../helpers/jsdomGlobals";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import TraceDataLive, { scansCsv, toTraceRecords } from "@/components/TraceDataLive";
import type { RecentScan } from "@/lib/recentScans";
import { fakeScansClient, scanRow } from "../helpers/fakeScansClient";

const push = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
jest.mock("@/lib/qrImage", () => ({ qrSvgDataUrl: async (text: string) => `data:image/svg+xml,${encodeURIComponent(text)}` }));

const BIN = "00000000-0000-0000-0000-0000000b1001";

beforeEach(() => {
  push.mockReset();
  window.print = jest.fn();
});

it("lists recent scans in the Trace Data table, live", async () => {
  const client = fakeScansClient({ rows: [scanRow("aaaaaaaa-0000-0000-0000-000000000001")] });
  render(<TraceDataLive client={client} />);
  const row = (await screen.findByText("Bin 000b1001")).closest("tr")!;
  expect(within(row).getByText("00000001")).toBeTruthy();
  expect(within(row).getByText("Demo Employee")).toBeTruthy();
  expect(within(row).getByText("—")).toBeTruthy();
  expect(screen.getByText(/Live: new scans appear automatically/)).toBeTruthy();
  expect(client.fake.queries[0]).toMatchObject({ table: "scans", limit: 200 });

  client.fake.rows = [scanRow("s2", { item_id: "11111111-2222-4333-8444-555555abcdef" }), ...client.fake.rows];
  await act(async () => client.fake.emitInsert({ id: "s2" }));
  expect(await screen.findByText("Bin 55abcdef")).toBeTruthy();
});

it("shows scans under Harvest only, and an error if they can't load", async () => {
  render(<TraceDataLive client={fakeScansClient({ rows: [scanRow("s1")] })} />);
  await screen.findByText("Bin 000b1001");
  fireEvent.click(screen.getByRole("button", { name: "Shipping" }));
  expect(screen.getByText("No shipping records yet.")).toBeTruthy();

  render(<TraceDataLive client={fakeScansClient({ error: { message: "JWT expired" } })} />);
  expect(await screen.findByText("JWT expired")).toBeTruthy();
});

it("lists only finalized routes in Shipping and opens their route trace", async () => {
  const routeId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeee12345678";
  const client = fakeScansClient({
    rows: [scanRow("s1")],
    routes: [
      {
        id: routeId,
        finalized_at: "2026-10-22T21:00:00Z",
        created_by: "employee-1",
        creator: { full_name: "Ana" },
      },
      {
        id: "bbbbbbbb-bbbb-cccc-dddd-eeeeeeee87654321",
        finalized_at: null,
        created_by: "employee-2",
        creator: { full_name: "Ben" },
      },
    ],
  });
  render(<TraceDataLive client={client} />);
  await screen.findByText("Bin 000b1001");
  expect(client.fake.queries.find((query) => query.table === "route_sessions")).toMatchObject({
    not: ["finalized_at", "is", null],
    order: ["finalized_at", { ascending: false }],
    limit: 200,
  });

  fireEvent.click(screen.getByRole("button", { name: "Shipping" }));
  const row = (await screen.findByText("Route 12345678")).closest("tr")!;
  expect(within(row).getByText("Ana")).toBeTruthy();
  fireEvent.click(within(row).getByRole("button", { name: /^Actions for Shipping/ }));
  expect(push).toHaveBeenCalledWith(`/trace/route/${routeId}`);
});

it("opens the bin's consumer page from a row's actions", async () => {
  render(<TraceDataLive client={fakeScansClient({ rows: [scanRow("s1")] })} />);
  await screen.findByText("Bin 000b1001");
  fireEvent.click(screen.getByRole("button", { name: /^Actions for Harvest/ }));
  expect(push).toHaveBeenCalledWith(`/trace/${BIN}`);
});

it("prints one label per selected bin, then clears the sheet", async () => {
  const other = "11111111-2222-4333-8444-555555abcdef";
  const client = fakeScansClient({ rows: [scanRow("s1"), scanRow("s2"), scanRow("s3", { item_id: other })] });
  render(<TraceDataLive client={client} />);
  await screen.findAllByText("Bin 000b1001");
  fireEvent.click(screen.getByRole("checkbox", { name: "Select all records on this page" }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Print QR" })));

  expect(window.print).toHaveBeenCalledTimes(1);
  const sheet = document.querySelector("[data-trace-qr-sheet]")!;
  expect([...sheet.querySelectorAll("img")].map((img) => img.getAttribute("alt"))).toEqual([
    "QR code for Bin 000b1001",
    "QR code for Bin 55abcdef",
  ]);
  expect(sheet.querySelector("img")!.getAttribute("src")).toContain(encodeURIComponent(`/trace/${BIN}`));

  await act(async () => window.dispatchEvent(new Event("afterprint")));
  expect(document.querySelector("[data-trace-qr-sheet]")).toBeNull();
});

it("shows why printing failed and lets you try again", async () => {
  window.print = jest.fn(() => {
    throw new Error("Printing is blocked");
  });
  render(<TraceDataLive client={fakeScansClient({ rows: [scanRow("s1")] })} />);
  await screen.findByText("Bin 000b1001");
  fireEvent.click(screen.getByRole("checkbox", { name: /^Select Harvest/ }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Print QR" })));
  expect(screen.getByText("Printing is blocked")).toBeTruthy();
  expect(document.querySelector("[data-trace-qr-sheet]")).toBeNull();
});

it("exports the scans as a CSV", async () => {
  const created: Blob[] = [];
  URL.createObjectURL = jest.fn((blob: Blob) => (created.push(blob), "blob:x"));
  URL.revokeObjectURL = jest.fn();
  const names: string[] = [];
  const click = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    names.push(this.download);
  });
  render(<TraceDataLive client={fakeScansClient({ rows: [scanRow("s1")] })} />);
  await screen.findByText("Bin 000b1001");
  fireEvent.click(screen.getByRole("button", { name: "Export" }));
  expect(click).toHaveBeenCalled();
  expect(document.querySelector("a[download]")).toBeNull();
  expect(names[0]).toMatch(/^harvest-scans-\d{4}-\d{2}-\d{2}\.csv$/);
  const text = await new Promise<string>((done) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result));
    reader.readAsText(created[0]);
  });
  expect(text).toContain(`"s1","Bin","${BIN}","Demo Employee"`);
  click.mockRestore();
});

const scan = (id: string, over: Partial<RecentScan> = {}): RecentScan => ({
  id,
  itemId: BIN,
  itemType: "Bin",
  scannedBy: "Ana",
  scannedAt: "2026-10-22T20:00:00Z",
  receivedAt: "2026-10-22T20:00:05Z",
  ...over,
});

it("keeps record ids unique even if two scans end the same way", () => {
  const { records, byRecord } = toTraceRecords([scan("aaaa-12345678"), scan("bbbb-12345678")]);
  expect(records.map((r) => r.id)).toEqual(["12345678", "bbbb-12345678"]);
  expect(byRecord.get("bbbb-12345678")!.id).toBe("bbbb-12345678");
});

it("stops spreadsheets running names as formulas", () => {
  const csv = scansCsv([scan("s1", { scannedBy: '=HYPERLINK("x")' })]);
  expect(csv.startsWith("﻿")).toBe(true);
  expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
});

it("leaves the Realtime channel when the section closes", async () => {
  const client = fakeScansClient({ rows: [scanRow("s1")] });
  const { unmount } = render(<TraceDataLive client={client} />);
  await screen.findByText("Bin 000b1001");
  unmount();
  expect(client.fake.removed).toEqual(client.fake.channels);
});

it("reloads with Refresh, and says when a scan synced late", async () => {
  const client = fakeScansClient({ rows: [] });
  render(<TraceDataLive client={client} />);
  await screen.findByText("No harvest records yet.");
  client.fake.rows = [scanRow("s1", { scanned_at: "2026-10-22T20:00:00Z", received_at: "2026-10-22T21:30:00Z" })];
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Refresh" })));
  const row = (await screen.findByText("Bin 000b1001")).closest("tr")!;
  expect(row.textContent).toMatch(/· synced /);
});

it("can print again even if the browser never says printing finished", async () => {
  render(<TraceDataLive client={fakeScansClient({ rows: [scanRow("s1")] })} />);
  await screen.findByText("Bin 000b1001");
  fireEvent.click(screen.getByRole("checkbox", { name: /^Select Harvest/ }));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Print QR" })));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Print QR" })));
  expect(window.print).toHaveBeenCalledTimes(2);
  expect(document.querySelectorAll("[data-trace-qr-sheet]")).toHaveLength(1);
  await act(async () => window.dispatchEvent(new Event("afterprint")));
});

it("doesn't print or leave a sheet behind if the admin leaves while labels are being made", async () => {
  let finish!: (url: string) => void;
  const qr = jest.requireMock("@/lib/qrImage") as { qrSvgDataUrl: (text: string) => Promise<string> };
  const original = qr.qrSvgDataUrl;
  qr.qrSvgDataUrl = () => new Promise((resolve) => (finish = resolve));
  try {
    const { unmount } = render(<TraceDataLive client={fakeScansClient({ rows: [scanRow("s1")] })} />);
    await screen.findByText("Bin 000b1001");
    fireEvent.click(screen.getByRole("checkbox", { name: /^Select Harvest/ }));
    fireEvent.click(screen.getByRole("button", { name: "Print QR" }));
    unmount();
    await act(async () => finish("data:image/svg+xml,x"));
    expect(window.print).not.toHaveBeenCalled();
    expect(document.querySelector("[data-trace-qr-sheet]")).toBeNull();
  } finally {
    qr.qrSvgDataUrl = original;
  }
});

it("ignores an older load that finishes after a newer one", async () => {
  const client = fakeScansClient({ rows: [] });
  const limit = jest.fn();
  let releaseOld!: () => void;
  type Result = { data: unknown; error: unknown };
  type Chain = { limit: (n: number) => Promise<Result> };
  const fake = client.fake as unknown as { from: (table: string) => Chain };
  const realFrom = fake.from.bind(fake);
  fake.from = (table: string) => {
    const chain = realFrom(table);
    const realLimit = chain.limit;
    chain.limit = (n: number) => {
      limit(n);
      if (limit.mock.calls.length === 2) {
        // The Refresh below: it answers late, with stale data.
        const stale = realLimit(n).then((r: Result) => ({ ...r, data: [] }));
        return new Promise<Result>((resolve) => (releaseOld = () => resolve(stale)));
      }
      return realLimit(n);
    };
    return chain;
  };
  render(<TraceDataLive client={client} />);
  await screen.findByText("No harvest records yet.");
  fireEvent.click(screen.getByRole("button", { name: "Refresh" })); // slow, stale
  client.fake.rows = [scanRow("s1")];
  await act(async () => client.fake.emitInsert({ id: "s1" })); // newer, fresh
  expect(await screen.findByText("Bin 000b1001")).toBeTruthy();
  await act(async () => releaseOld());
  expect(screen.getByText("Bin 000b1001")).toBeTruthy();
});

it("guards cells that start with a tab or carriage return too", () => {
  expect(scansCsv([scan("s1", { scannedBy: "\t=1+1" })])).toContain(`"'\t=1+1"`);
});
