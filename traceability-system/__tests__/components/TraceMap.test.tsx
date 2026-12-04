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

  expect(screen.getByText(/No finalized shipping route is available/)).toBeTruthy();
  expect(screen.getByTestId("map-canvas").getAttribute("data-stop-count")).toBe("0");
});

it("explains that two locations are needed for a route", () => {
  render(<TraceMap stops={[stops[0]]} />);

  expect(screen.getByText(/at least two recorded stops have coordinates/)).toBeTruthy();
  expect(screen.getByTestId("map-canvas").getAttribute("data-stop-count")).toBe("1");
});

it("passes valid locations through and reports stops without valid coordinates", () => {
  render(
    <TraceMap
      stops={[
        ...stops,
        { id: "invalid", label: "Invalid", latitude: 91, longitude: -121 },
      ]}
    />
  );

  expect(screen.getByText("Follow this finalized route from stop to stop.")).toBeTruthy();
  expect(screen.getByRole("status").textContent).toMatch(/1 recorded stop do not have valid coordinates/);
  expect(screen.getByTestId("map-canvas").getAttribute("data-stop-count")).toBe("2");
});

it("keeps the recorded stop list when no coordinates are available for the map", () => {
  render(
    <TraceMap
      stops={[{ id: "farm", label: "Farm", latitude: null, longitude: null }]}
    />
  );

  expect(screen.getByText(/Recorded stops are listed below/)).toBeTruthy();
  expect(screen.getByRole("status").textContent).toMatch(/1 recorded stop do not have valid coordinates/);
  expect(screen.getByTestId("map-canvas").getAttribute("data-stop-count")).toBe("0");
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

  expect(screen.getByText("Follow this finalized route from stop to stop.")).toBeTruthy();
});

it("announces a location-loader error", () => {
  render(<TraceMap stops={[]} error="Unable to load locations." />);

  expect(screen.getByRole("alert").textContent).toBe("Unable to load locations.");
});
