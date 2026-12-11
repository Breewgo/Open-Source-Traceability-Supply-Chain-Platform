/**
 * @jest-environment jsdom
 */
import { fireEvent, render, screen } from "@testing-library/react";
import TraceView, { journeyOf } from "@/components/TraceView";
import type { Trace } from "@/lib/trace";

jest.mock("@/components/TraceMap", () => ({
  __esModule: true,
  default: () => null,
}));

const trace: Trace = {
  id: "00000000-0000-0000-0000-0000000b1001",
  item_type: "Bin",
  company: "Demo Pomegranate Farm",
  created_at: "2026-10-01T16:00:00Z",
  details: [{ label: "Harvest Date", value: "2026-10-01" }],
  scans: [
    { id: "s2", scanned_at: "2026-10-22T21:00:00Z" },
    { id: "s1", scanned_at: "2026-10-22T20:00:00Z" },
  ],
};

it("shows the real item, its public details and where it came from", () => {
  render(<TraceView trace={trace} />);
  expect(screen.getByRole("heading", { name: "Bin" })).toBeTruthy();
  expect(screen.getByText("#0B1001 · From Demo Pomegranate Farm")).toBeTruthy();
  expect(screen.getByText("Harvest Date")).toBeTruthy();
  expect(screen.getByText("2026-10-01")).toBeTruthy();
});

it("lets the customer report a problem with the product", () => {
  render(<TraceView trace={trace} />);
  expect(screen.getByRole("heading", { name: "Something wrong with this product?" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Report a problem" })).toBeTruthy();
});

it("formats a public structured address with its configured label", () => {
  render(<TraceView trace={{ ...trace, details: [{ label: "Receiving gate",
    value: { name: "Warehouse", street: "1 Main St", city: "Davis", state: "CA", postal: "95616", country: "US" } }] }} />);
  expect(screen.getByText("Receiving gate")).toBeTruthy();
  expect(screen.getByText("Warehouse · 1 Main St · Davis, CA 95616, US")).toBeTruthy();
});

it("lists the journey oldest first: registered, then each scan", () => {
  render(<TraceView trace={trace} />);
  const stops = screen.getAllByRole("listitem").map((li) => li.textContent);
  expect(stops).toEqual([
    "Registered by Demo Pomegranate FarmBinOct 1",
    "Scanned in the fieldOct 22, 1:00 PM PTOct 22",
    "Scanned againOct 22, 2:00 PM PTOct 22",
  ]);
});

it("shows named locations as numbered journey steps instead of header facts", () => {
  const mapStops = [
    { id: "farm", label: "Farm", latitude: 38.5, longitude: -121.5, recordedAt: "2026-10-10T16:00:00Z" },
    { id: "market", label: "Market", latitude: 38.6, longitude: -121.4, recordedAt: "2026-10-20T16:00:00Z" },
  ];
  const traceWithLocation: Trace = {
    ...trace,
    details: [
      { label: "Location Name", value: "Farm" },
      { label: "Harvest Date", value: "2026-10-01" },
    ],
  };

  render(<TraceView trace={traceWithLocation} mapStops={mapStops} />);

  expect(screen.getByRole("banner").textContent).not.toContain("Location Name");
  expect(screen.getByText("Farm", { exact: true })).toBeTruthy();
  expect(screen.queryByText("Location Name")).toBeNull();
  expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
    "Registered by Demo Pomegranate FarmBinOct 1",
    "1FarmOct 10, 9:00 AM PTOct 10",
    "2MarketOct 20, 9:00 AM PTOct 20",
    "Scanned in the fieldOct 22, 1:00 PM PTOct 22",
    "Scanned againOct 22, 2:00 PM PTOct 22",
  ]);
});

it("keeps recorded stop name and timestamp in the journey without coordinates", () => {
  const mapStops = [
    { id: "farm", label: "Farm at scan time", latitude: null, longitude: null, recordedAt: "2026-10-10T16:00:00Z" },
  ];

  render(<TraceView trace={trace} mapStops={mapStops} />);

  expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toContain(
    "1Farm at scan timeOct 10, 9:00 AM PTOct 10"
  );
});

it("says so when there are no scans yet", () => {
  render(<TraceView trace={{ ...trace, scans: [] }} />);
  expect(screen.getByText("No scans recorded yet.")).toBeTruthy();
  expect(journeyOf({ ...trace, scans: [] })).toHaveLength(1);
});

it("shows a Route item's finalized shipment stops in its consumer view", () => {
  const routeTrace: Trace = {
    ...trace,
    item_type: "Route",
    details: [{ label: "Route Name", value: "Merced delivery" }],
    scans: [],
  };
  const mapStops = [{
    id: "stop-1",
    label: "UC Merced",
    latitude: 37.36,
    longitude: -120.42,
    recordedAt: "2026-10-10T16:00:00Z",
    scans: [{
      id: "scan-1",
      label: "Orchard bin 1",
      scannedAt: "2026-10-10T16:05:00Z",
    }],
  }];

  render(<TraceView trace={routeTrace} mapStops={mapStops} routeFinalizedAt="2026-10-10T17:00:00Z" />);

  expect(screen.getByRole("heading", { name: "Shipment journey" })).toBeTruthy();
  expect(screen.getByText("Recorded truck stops for this finalized shipment.")).toBeTruthy();
  expect(screen.queryByText("Merced delivery")).toBeNull();
  expect(screen.queryByText("Route Name")).toBeNull();
  expect(screen.getByText("UC Merced")).toBeTruthy();
  expect(screen.getByText("Finalized Oct 10, 10:00 AM PT")).toBeTruthy();
  expect(screen.getByText("Orchard bin 1")).toBeTruthy();
  expect(screen.getByText("Oct 10, 9:05 AM PT")).toBeTruthy();
  expect(screen.queryByText("No scans recorded yet.")).toBeNull();
  expect(screen.getByRole("heading", { name: "Something wrong with this shipment?" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Report a problem" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Report a problem" }));
  expect(screen.getByPlaceholderText("e.g. One of the listed items was missing at delivery.")).toBeTruthy();
});

it("explains when a Route item has no finalized shipment", () => {
  render(<TraceView trace={{ ...trace, item_type: "Route", details: [], scans: [] }} />);
  expect(screen.getByText("This shipment has no finalized route details yet.")).toBeTruthy();
});

it("doesn't contain the old hard-coded product", () => {
  render(<TraceView trace={trace} />);
  expect(screen.queryByText("Pomegranate Concentrate")).toBeNull();
  expect(screen.queryByText(/HV-0412/)).toBeNull();
});
