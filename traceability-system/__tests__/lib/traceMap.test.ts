import { getTraceMapStops, getTraceMapRoute } from "@/lib/traceMap";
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
    ],
  });
  expect(rpc).toHaveBeenCalledWith("trace_stops", { p_item_id: itemId });
  expect(from).not.toHaveBeenCalled();
});

it("keeps a stop with its recorded label and time when coordinates are unavailable", async () => {
  const rpc = jest.fn().mockResolvedValue({
    data: [
      {
        trip_id: "trip-1",
        id: "stop-1",
        label: "Recorded farm",
        latitude: null,
        longitude: null,
        recorded_at: "2026-10-22T20:00:00Z",
      },
    ],
    error: null,
  });
  jest.mocked(createAdminClient).mockReturnValue({ rpc } as never);

  await expect(getTraceMapRoute("route-1")).resolves.toEqual({
    stops: [
      {
        id: "stop-1",
        tripId: "trip-1",
        label: "Recorded farm",
        latitude: null,
        longitude: null,
        recordedAt: "2026-10-22T20:00:00Z",
      },
    ],
  });
  expect(rpc).toHaveBeenCalledWith("trace_route_stops", { p_route_id: "route-1" });
});

it("surfaces errors from the trace-stops RPC", async () => {
  const rpc = jest.fn().mockResolvedValue({
    data: null,
    error: { message: "Database unavailable." },
  });
  jest.mocked(createAdminClient).mockReturnValue({ rpc } as never);

  await expect(getTraceMapStops(itemId)).rejects.toThrow("Database unavailable.");
});
