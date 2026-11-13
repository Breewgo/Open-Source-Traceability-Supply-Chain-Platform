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
    CircleMarker: ({ center, children }: { center: number[]; children: React.ReactNode }) =>
      React.createElement("div", { "data-testid": "marker", "data-center": JSON.stringify(center) }, children),
    Polyline: ({ positions }: { positions: number[][] }) =>
      React.createElement("div", {
        "data-testid": "route",
        "data-positions": JSON.stringify(positions),
      }),
    Popup: ({ children }: { children: React.ReactNode }) => React.createElement("div", null, children),
    TileLayer: () => null,
    Tooltip: ({ children }: { children: React.ReactNode }) => React.createElement("span", null, children),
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
