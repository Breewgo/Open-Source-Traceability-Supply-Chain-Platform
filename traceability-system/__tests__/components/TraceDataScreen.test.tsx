/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import TraceDataScreen, { type TraceRecord } from "@/components/TraceDataScreen";

const record = (n: number, over: Partial<TraceRecord> = {}): TraceRecord => ({
  id: `h${n}`,
  traceType: "Harvest",
  lineId: "—",
  binId: `Bin ${n}`,
  user: n % 2 ? "Ana" : "Eli",
  timestamp: `10/${n}/2026`,
  ...over,
});
const seven = Array.from({ length: 7 }, (_, i) => record(i + 1));
const rows = () => screen.getAllByRole("row").slice(1);

it("shows five records a page and pages through the rest", () => {
  render(<TraceDataScreen records={seven} />);
  expect(rows()).toHaveLength(5);
  expect(screen.getByText("Showing 1–5 of 7 records")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Previous page" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  expect(rows()).toHaveLength(2);
  expect(screen.getByText("Showing 6–7 of 7 records")).toBeTruthy();
  expect((screen.getByRole("button", { name: "Next page" }) as HTMLButtonElement).disabled).toBe(true);
});

it("searches every column and says when nothing matches", () => {
  render(<TraceDataScreen records={seven} />);
  fireEvent.change(screen.getByPlaceholderText("Search records..."), { target: { value: "eli" } });
  expect(rows().map((r) => within(r).getAllByRole("cell")[1].textContent)).toEqual(["h2", "h4", "h6"]);
  fireEvent.change(screen.getByPlaceholderText("Search records..."), { target: { value: "zzz" } });
  expect(screen.getByText("No records match your search.")).toBeTruthy();
});

it("selects the page, passes the selection to Print QR, and only exports or prints when wired up", () => {
  const onPrintQr = jest.fn();
  const onExport = jest.fn();
  const { rerender } = render(<TraceDataScreen records={seven} />);
  expect((screen.getByRole("button", { name: "Export" }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole("button", { name: /Add Trace/ }) as HTMLButtonElement).disabled).toBe(true);

  rerender(<TraceDataScreen records={seven} onPrintQr={onPrintQr} onExport={onExport} />);
  expect((screen.getByRole("button", { name: "Print QR" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox", { name: "Select all records on this page" }));
  expect(screen.getByText(/5 selected/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Print QR" }));
  expect(onPrintQr.mock.calls[0][0].map((r: TraceRecord) => r.id)).toEqual(["h1", "h2", "h3", "h4", "h5"]);
  fireEvent.click(screen.getByRole("button", { name: "Export" }));
  expect(onExport.mock.calls[0][0]).toHaveLength(5); // the selection, not everything

  fireEvent.click(screen.getByRole("checkbox", { name: "Select all records on this page" }));
  fireEvent.click(screen.getByRole("button", { name: "Export" }));
  expect(onExport.mock.calls[1][0]).toHaveLength(7); // nothing selected: all of them
});

it("filters by trace type and clears the selection when switching", () => {
  render(<TraceDataScreen records={[record(1), record(2, { id: "s1", traceType: "Shipping" })]} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Select Harvest h1" }));
  fireEvent.click(screen.getByRole("button", { name: "Shipping" }));
  expect(rows().map((r) => within(r).getAllByRole("cell")[1].textContent)).toEqual(["s1"]);
  expect(screen.queryByText(/selected/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Processing" }));
  expect(screen.getByText("No processing records yet.")).toBeTruthy();
});
