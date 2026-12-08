import { getRouteTraceStops, getTraceMapStops } from "@/lib/traceMap";
import { createAdminClient } from "@/lib/supabaseAdmin";

jest.mock("@/lib/supabaseAdmin", () => ({ createAdminClient: jest.fn() }));

const itemId = "00000000-0000-0000-0000-0000000b1001";

beforeEach(() => {
  jest.clearAllMocks();
});

it("requires the server key to read private route stops", async () => {
  jest.mocked(createAdminClient).mockReturnValue(null);

  await expect(getTraceMapStops(itemId)).rejects.toThrow("SUPABASE_SERVICE_ROLE_KEY");
});

it("uses the recorded stop label and coordinates without reading the current truck record", async () => {
  const rpc = jest.fn().mockResolvedValue({
    data: [
      {
        trip_id: "trip-1",
        id: "stop-1",
        label: "UC Merced at scan time",
        latitude: 37.36,
        longitude: -120.42,
        recorded_at: "2026-10-22T20:00:00Z",
      },
      {
        trip_id: "trip-1",
        id: "stop-2",
        label: "Delivery at scan time",
        latitude: 37.4,
        longitude: -120.4,
        recorded_at: "2026-10-22T21:00:00Z",
      },
    ],
    error: null,
  });
  const from = jest.fn();
  jest.mocked(createAdminClient).mockReturnValue({ rpc, from } as never);

  await expect(getTraceMapStops(itemId)).resolves.toEqual({
    stops: [
      {
        id: "stop-1",
        tripId: "trip-1",
        label: "UC Merced at scan time",
        latitude: 37.36,
        longitude: -120.42,
        recordedAt: "2026-10-22T20:00:00Z",
      },
      {
        id: "stop-2",
        tripId: "trip-1",
        label: "Delivery at scan time",
        latitude: 37.4,
        longitude: -120.4,
        recordedAt: "2026-10-22T21:00:00Z",
      },
    ],
  });
  expect(rpc).toHaveBeenCalledWith("trace_stops", { p_item_id: itemId });
  expect(from).not.toHaveBeenCalled();
});

it("surfaces errors from the trace-stops RPC", async () => {
  const rpc = jest.fn().mockResolvedValue({
    data: null,
    error: { message: "Database unavailable." },
  });
  jest.mocked(createAdminClient).mockReturnValue({ rpc } as never);

  await expect(getTraceMapStops(itemId)).rejects.toThrow("Database unavailable.");
});

it("returns no trace stops when the RPC has no data", async () => {
  const rpc = jest.fn().mockResolvedValue({ data: null, error: null });
  jest.mocked(createAdminClient).mockReturnValue({ rpc } as never);

  await expect(getTraceMapStops(itemId)).resolves.toEqual({ stops: [] });
});

it("maps finalized Route stops and scanned items from the Route RPC", async () => {
  const rpc = jest.fn().mockResolvedValue({
    data: [
      {
        trip_id: "trip-1",
        id: "stop-1",
        label: "UC Merced",
        latitude: 37.36,
        longitude: -120.42,
        recorded_at: "2026-10-22T20:00:00Z",
        finalized_at: "2026-10-22T21:00:00Z",
        scans: [{ id: "scan-1", label: "Orchard bin", scanned_at: "2026-10-22T20:05:00Z" }],
      },
    ],
    error: null,
  });
  jest.mocked(createAdminClient).mockReturnValue({ rpc } as never);

  await expect(getRouteTraceStops(itemId)).resolves.toEqual({
    finalizedAt: "2026-10-22T21:00:00Z",
    stops: [
      {
        id: "stop-1",
        tripId: "trip-1",
        label: "UC Merced",
        latitude: 37.36,
        longitude: -120.42,
        recordedAt: "2026-10-22T20:00:00Z",
        scans: [{ id: "scan-1", label: "Orchard bin", scannedAt: "2026-10-22T20:05:00Z" }],
      },
    ],
  });
  expect(rpc).toHaveBeenCalledWith("trace_route_item_stops", { p_route_item_id: itemId });
});

it("requires the server key to read Route shipment stops", async () => {
  jest.mocked(createAdminClient).mockReturnValue(null);

  await expect(getRouteTraceStops(itemId)).rejects.toThrow("SUPABASE_SERVICE_ROLE_KEY");
});

it("surfaces errors from the Route stop lookup", async () => {
  const rpc = jest.fn().mockResolvedValue({ data: null, error: { message: "Route lookup failed." } });
  jest.mocked(createAdminClient).mockReturnValue({ rpc } as never);

  await expect(getRouteTraceStops(itemId)).rejects.toThrow("Route lookup failed.");
});

it("returns an empty Route preview when there are no finalized stops", async () => {
  const rpc = jest.fn().mockResolvedValue({ data: null, error: null });
  jest.mocked(createAdminClient).mockReturnValue({ rpc } as never);

  await expect(getRouteTraceStops(itemId)).resolves.toEqual({ finalizedAt: null, stops: [] });
});
