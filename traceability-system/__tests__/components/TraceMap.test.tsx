/**
 * @jest-environment jsdom
 */
import { render, screen } from "@testing-library/react";
import TraceMap from "@/components/TraceMap";
import type { TraceMapStop } from "@/lib/traceMap";

jest.mock("next/dynamic", () => ({
  __esModule: true,
  default: () => {
    const React = jest.requireActual<typeof import("react")>("react");
    return ({ stops }: { stops: TraceMapStop[] }) =>
      React.createElement("div", {
        "data-testid": "map-canvas",
        "data-stop-count": stops.length,
      });
  },
}));

const stops: TraceMapStop[] = [
  { id: "farm", label: "Farm", latitude: 38.5, longitude: -121.5 },
  { id: "market", label: "Market", latitude: 38.6, longitude: -121.4 },
];

it("shows the empty state when no recorded locations are available", () => {
  render(<TraceMap stops={[]} />);

  expect(screen.getByText(/No truck addresses are linked to this item’s trips yet/)).toBeTruthy();
  expect(screen.getByTestId("map-canvas").getAttribute("data-stop-count")).toBe("0");
});

it("explains that two locations are needed for a route", () => {
  render(<TraceMap stops={[stops[0]]} />);

  expect(screen.getByText(/at least two truck addresses/)).toBeTruthy();
  expect(screen.getByTestId("map-canvas").getAttribute("data-stop-count")).toBe("1");
});

it("passes valid locations through and reports discarded invalid coordinates", () => {
  render(
    <TraceMap
      stops={[
        ...stops,
        { id: "invalid", label: "Invalid", latitude: 91, longitude: -121 },
      ]}
    />
  );

  expect(screen.getByText(/each scanned truck item’s saved address in trip order/)).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toMatch(/1 recorded location could not be shown/);
  expect(screen.getByTestId("map-canvas").getAttribute("data-stop-count")).toBe("2");
});

it("connects truck addresses from separate trips", () => {
  render(
    <TraceMap
      stops={[
        { ...stops[0], id: "farm", tripId: "trip-1" },
        { ...stops[1], id: "market", tripId: "trip-2" },
      ]}
    />
  );

  expect(screen.getByText(/each scanned truck item’s saved address in trip order/)).toBeTruthy();
});

it("announces a location-loader error", () => {
  render(<TraceMap stops={[]} error="Unable to load locations." />);

  expect(screen.getByRole("alert").textContent).toBe("Unable to load locations.");
});
