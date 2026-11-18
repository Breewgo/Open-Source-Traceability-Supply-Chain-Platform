/**
 * @jest-environment jsdom
 */
import { render, screen } from "@testing-library/react";
import { act, StrictMode } from "react";
import { Map as LeafletMap } from "leaflet";
import TraceMapCanvas from "@/components/TraceMapCanvas";
import type { TraceMapStop } from "@/lib/traceMap";

jest.mock("react-leaflet", () => {
  const React = jest.requireActual<typeof import("react")>("react");

  return {
    Marker: ({
      position,
      icon,
      title,
      children,
    }: {
      position: number[];
      icon: { options: { html: string; iconAnchor: number[] } };
      title: string;
      children: React.ReactNode;
    }) => {
      const number = icon.options.html.match(/>(\d+)<\/span>/)?.[1];
      return React.createElement(
        "div",
        {
          "data-testid": "marker",
          "data-center": JSON.stringify(position),
          "data-icon-anchor": JSON.stringify(icon.options.iconAnchor),
          title,
        },
        React.createElement("span", null, number),
        children
      );
    },
    Polyline: ({ positions }: { positions: number[][] }) =>
      React.createElement("div", {
        "data-testid": "route",
        "data-positions": JSON.stringify(positions),
      }),
    Popup: ({ children }: { children: React.ReactNode }) => React.createElement("div", null, children),
    TileLayer: () => null,
    useMap: () => ({ fitBounds: jest.fn(), setView: jest.fn() }),
  };
});

jest.mock("@react-leaflet/core", () => {
  const React = jest.requireActual<typeof import("react")>("react");

  return {
    LeafletContext: React.createContext(null),
    createLeafletContext: (map: unknown) => ({ map, __version: 1 }),
  };
});

jest.mock("leaflet", () => ({
  Map: jest.fn().mockImplementation((container: HTMLElement) => ({
    getContainer: () => container,
    setView: jest.fn(),
    remove: jest.fn(),
  })),
  divIcon: (options: unknown) => ({ options }),
}));

const stops: TraceMapStop[] = [
  {
    id: "farm",
    label: "Farm",
    latitude: 38.5,
    longitude: -121.5,
    recordedAt: "2026-10-22T20:00:00Z",
  },
  { id: "market", label: "Market", latitude: 38.6, longitude: -121.4 },
];

const originalFetch = global.fetch;

afterEach(() => {
  global.fetch = originalFetch;
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

it("keeps the Leaflet map alive during Strict Mode ref replay", async () => {
  const { unmount } = render(
    <StrictMode>
      <TraceMapCanvas stops={[]} />
    </StrictMode>
  );
  const map = jest.mocked(LeafletMap).mock.results[0].value;

  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(LeafletMap).toHaveBeenCalledTimes(1);
  expect(map.remove).not.toHaveBeenCalled();

  unmount();
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(map.remove).toHaveBeenCalledTimes(1);
});

it("renders ordered markers and draws the OSRM route with Leaflet coordinates", async () => {
  const fetchMock = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      code: "Ok",
      waypoints: [{}, {}],
      routes: [{ geometry: { coordinates: [[-121.5, 38.5], [-121.45, 38.55], [-121.4, 38.6]] } }],
    }),
  });
  global.fetch = fetchMock as typeof fetch;

  render(<TraceMapCanvas stops={stops} />);
  const route = await screen.findByTestId("route");

  expect(fetchMock).toHaveBeenCalledWith(
    expect.stringContaining("-121.5,38.5;-121.4,38.6"),
    expect.objectContaining({ signal: expect.any(AbortSignal) })
  );
  expect(JSON.parse(route.getAttribute("data-positions")!)).toEqual([
    [38.5, -121.5],
    [38.55, -121.45],
    [38.6, -121.4],
  ]);
  expect(screen.getAllByTestId("marker")).toHaveLength(2);
  expect(screen.getByText("Farm")).toBeTruthy();
  expect(screen.getByText("Market")).toBeTruthy();
  expect(screen.getByText(/Oct 22, 2026, 1:00 PM PT/)).toBeTruthy();
});

it("routes and displays every location across multiple OSRM requests", async () => {
  const manyStops = Array.from({ length: 30 }, (_, index) => ({
    id: `stop-${index + 1}`,
    label: `Stop ${index + 1}`,
    latitude: 38 + index / 100,
    longitude: -121 - index / 100,
  }));
  const fetchMock = jest.fn();
  fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
    const coordinates = String(input)
      .split("/route/v1/driving/")[1]
      .split("?")[0]
      .split(";")
      .map((coordinate) => coordinate.split(",").map(Number));
    return {
      ok: true,
      json: async () => ({
        code: "Ok",
        waypoints: coordinates.map(() => ({})),
        routes: [{ geometry: { coordinates } }],
      }),
    };
  });
  global.fetch = fetchMock as typeof fetch;

  render(<TraceMapCanvas stops={manyStops} />);

  const route = await screen.findByTestId("route");
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls[0][0]).toContain(
    manyStops.slice(0, 25).map((stop) => `${stop.longitude},${stop.latitude}`).join(";")
  );
  expect(fetchMock.mock.calls[1][0]).toContain(
    manyStops.slice(24).map((stop) => `${stop.longitude},${stop.latitude}`).join(";")
  );
  expect(JSON.parse(route.getAttribute("data-positions")!)).toEqual(
    manyStops.map((stop) => [stop.latitude, stop.longitude])
  );
  expect(screen.getAllByTestId("marker")).toHaveLength(manyStops.length);
  expect(screen.getByText("30")).toBeTruthy();
});

it("routes four scanned truck addresses in order and updates the route for a new trip", async () => {
  const truckAddresses: TraceMapStop[] = [
    { id: "truck-1", tripId: "trip-1", label: "UCSD", latitude: 32.88, longitude: -117.23 },
    { id: "truck-2", tripId: "trip-2", label: "UCLA", latitude: 34.07, longitude: -118.44 },
    { id: "truck-3", tripId: "trip-3", label: "UCSC", latitude: 36.99, longitude: -122.06 },
    { id: "truck-4", tripId: "trip-4", label: "Davis", latitude: 38.54, longitude: -121.74 },
  ];
  const fetchMock = jest.fn().mockImplementation(async (input: RequestInfo | URL) => {
    const coordinates = String(input)
      .split("/route/v1/driving/")[1]
      .split("?")[0]
      .split(";")
      .map((coordinate) => coordinate.split(",").map(Number));
    return {
      ok: true,
      json: async () => ({
        code: "Ok",
        waypoints: coordinates.map(() => ({})),
        routes: [{ geometry: { coordinates } }],
      }),
    };
  });
  global.fetch = fetchMock as typeof fetch;

  const { rerender } = render(<TraceMapCanvas stops={truckAddresses} />);

  const route = await screen.findByTestId("route");
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][0]).toContain(
    "-117.23,32.88;-118.44,34.07;-122.06,36.99;-121.74,38.54"
  );
  expect(JSON.parse(route.getAttribute("data-positions")!)).toEqual([
    [32.88, -117.23],
    [34.07, -118.44],
    [36.99, -122.06],
    [38.54, -121.74],
  ]);

  const latestAddress = {
    id: "truck-5",
    tripId: "trip-5",
    label: "Merced",
    latitude: 37.3,
    longitude: -120.48,
  };
  rerender(<TraceMapCanvas stops={[...truckAddresses, latestAddress]} />);

  const updatedRoute = await screen.findByTestId("route");
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls[1][0]).toContain(
    "-117.23,32.88;-118.44,34.07;-122.06,36.99;-121.74,38.54;-120.48,37.3"
  );
  expect(JSON.parse(updatedRoute.getAttribute("data-positions")!)).toEqual([
    [32.88, -117.23],
    [34.07, -118.44],
    [36.99, -122.06],
    [38.54, -121.74],
    [37.3, -120.48],
  ]);
});

it("reloads the route when trip identity changes even if the coordinates do not", async () => {
  const fetchMock = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      code: "Ok",
      waypoints: [{}, {}],
      routes: [{ geometry: { coordinates: [[-121.5, 38.5], [-121.4, 38.6]] } }],
    }),
  });
  global.fetch = fetchMock as typeof fetch;
  const { rerender } = render(
    <TraceMapCanvas stops={stops.map((stop) => ({ ...stop, tripId: "trip-1" }))} />
  );
  await screen.findByTestId("route");

  rerender(<TraceMapCanvas stops={stops.map((stop) => ({ ...stop, tripId: "trip-2" }))} />);
  await screen.findByTestId("route");

  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("shows sequential labels for locations recorded at the same place", async () => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      code: "Ok",
      waypoints: [{}, {}, {}],
      routes: [{ geometry: { coordinates: [[-121.5, 38.5], [-121.5, 38.5], [-121.5, 38.5]] } }],
    }),
  }) as typeof fetch;
  const colocatedStops = [1, 2, 3].map((number) => ({ ...stops[0], id: `same-${number}` }));

  render(<TraceMapCanvas stops={colocatedStops} />);
  await screen.findByTestId("route");

  const labels = screen.getAllByText(/^[123]$/);
  expect(labels.map((label) => label.textContent)).toEqual(["1", "2", "3"]);
  expect(new Set(
    screen.getAllByTestId("marker").map((marker) => marker.getAttribute("data-icon-anchor"))
  ).size).toBe(3);
  expect(global.fetch).toHaveBeenCalledWith(
    expect.stringContaining("-121.5,38.5;-121.5,38.5;-121.5,38.5"),
    expect.objectContaining({ signal: expect.any(AbortSignal) })
  );
});

it("does not request a route until two locations exist", () => {
  const fetchMock = jest.fn();
  global.fetch = fetchMock as typeof fetch;

  render(<TraceMapCanvas stops={[stops[0]]} />);

  expect(fetchMock).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Traceability route map")).toBeTruthy();
  expect(jest.mocked(LeafletMap).mock.results[0].value.setView).toHaveBeenCalledWith(
    [38.5, -121.5],
    2
  );
  expect(screen.getAllByTestId("marker")).toHaveLength(1);
});

it("shows a clear message when OSRM cannot provide route geometry", async () => {
  const fetchMock = jest.fn().mockResolvedValue({ ok: false, status: 503 });
  global.fetch = fetchMock as typeof fetch;
  jest.spyOn(console, "error").mockImplementation(() => {});

  render(<TraceMapCanvas stops={stops} />);

  expect((await screen.findByRole("alert")).textContent).toBe(
    "The driving route could not be loaded. Recorded locations are still shown."
  );
});
