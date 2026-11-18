import { getTraceMapStops } from "@/lib/traceMap";
import { createAdminClient } from "@/lib/supabaseAdmin";

jest.mock("@/lib/supabaseAdmin", () => ({ createAdminClient: jest.fn() }));

const itemId = "00000000-0000-0000-0000-0000000b1001";
const originalFetch = global.fetch;

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  global.fetch = originalFetch;
});

it("requires the server key to read private truck addresses", async () => {
  jest.mocked(createAdminClient).mockReturnValue(null);

  await expect(getTraceMapStops(itemId)).rejects.toThrow("SUPABASE_SERVICE_ROLE_KEY");
});

it("loads every ordered trip stop for the scanned item", async () => {
  const rpc = jest.fn().mockResolvedValue({
    data: [
      { trip_id: "trip-1", trip_started_at: "2026-10-22T19:00:00Z", truck_item_id: "truck-1",
        id: "stop-1", label: "Farm", latitude: 38.5, longitude: -121.5, recorded_at: "2026-10-22T20:00:00Z" },
      { trip_id: "trip-1", trip_started_at: "2026-10-22T19:00:00Z", truck_item_id: "truck-1",
        id: "stop-2", label: "Market", latitude: 38.6, longitude: -121.4, recorded_at: "2026-10-22T21:00:00Z" },
    ],
    error: null,
  });
  const inFilter = jest.fn().mockResolvedValue({
    data: [{ id: "truck-1", data: { label: "Truck", street: "1 Main St", city: "Davis", state: "CA", postal: "95616", country: "USA" } }],
    error: null,
  });
  const select = jest.fn().mockReturnValue({ in: inFilter });
  const from = jest.fn().mockReturnValue({ select });
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => [{ lat: "38.4", lon: "-121.6" }],
  }) as typeof fetch;
  jest.mocked(createAdminClient).mockReturnValue({ rpc, from } as never);

  await expect(getTraceMapStops(itemId)).resolves.toEqual([
    { id: "truck-trip-1", label: "Truck", latitude: 38.4, longitude: -121.6, recordedAt: "2026-10-22T19:00:00Z" },
    { id: "stop-1", label: "Farm", latitude: 38.5, longitude: -121.5, recordedAt: "2026-10-22T20:00:00Z" },
    { id: "stop-2", label: "Market", latitude: 38.6, longitude: -121.4, recordedAt: "2026-10-22T21:00:00Z" },
  ]);
  expect(rpc).toHaveBeenCalledWith("trace_stops", { p_item_id: itemId });
  expect(from).toHaveBeenCalledWith("items");
  expect(inFilter).toHaveBeenCalledWith("id", ["truck-1"]);
  const requestedUrl = new URL(String(jest.mocked(global.fetch).mock.calls[0][0]));
  expect(requestedUrl.searchParams.get("street")).toBe("1 Main St");
  expect(jest.mocked(global.fetch).mock.calls[0][1]).toEqual(
    expect.objectContaining({ headers: { "User-Agent": expect.any(String) } })
  );
});

it("surfaces errors from the trace-stops RPC", async () => {
  const rpc = jest.fn().mockResolvedValue({
    data: null,
    error: { message: "Database unavailable." },
  });
  jest.mocked(createAdminClient).mockReturnValue({ rpc } as never);

  await expect(getTraceMapStops(itemId)).rejects.toThrow("Database unavailable.");
});
