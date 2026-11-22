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

it("uses each scanned truck item's saved address in trip order, even for a repeated address", async () => {
  const rpc = jest.fn().mockResolvedValue({
    data: [
      { trip_id: "trip-1", trip_started_at: "2026-10-22T19:00:00Z", truck_item_id: "truck-1",
        id: "stop-1", label: "Farm", latitude: 38.5, longitude: -121.5, recorded_at: "2026-10-22T20:00:00Z" },
      { trip_id: "trip-1", trip_started_at: "2026-10-22T19:00:00Z", truck_item_id: "truck-1",
        id: "stop-2", label: "Market", latitude: 38.6, longitude: -121.4, recorded_at: "2026-10-22T21:00:00Z" },
      { trip_id: "trip-2", trip_started_at: "2026-10-23T19:00:00Z", truck_item_id: "truck-2",
        id: "stop-3", label: "Another stop", latitude: 37.6, longitude: -121.2, recorded_at: "2026-10-23T21:00:00Z" },
      { trip_id: "trip-3", trip_started_at: "2026-10-24T19:00:00Z", truck_item_id: "truck-3",
        id: "stop-4", label: "Next stop", latitude: 37.7, longitude: -121.1, recorded_at: "2026-10-24T21:00:00Z" },
      { trip_id: "trip-4", trip_started_at: "2026-10-25T19:00:00Z", truck_item_id: "truck-4",
        id: "stop-5", label: "Final stop", latitude: 37.8, longitude: -121, recorded_at: "2026-10-25T21:00:00Z" },
    ],
    error: null,
  });
  const inFilter = jest.fn().mockResolvedValue({
    data: [
      { id: "truck-1", data: { location: "Davis Hub", street: "1 Main St", city: "Davis", state: "CA", postal: "95616", country: "USA" } },
      { id: "truck-2", data: { location: "Davis Hub Annex", street: " 1 Main St ", city: "Davis", state: "CA", postal: "95616", country: "USA" } },
      { id: "truck-3", data: { location: "UCLA", street: "405 Hilgard Ave", city: "Los Angeles", state: "CA", postal: "90095", country: "USA" } },
      { id: "truck-4", data: { location: "UCSC", street: "1156 High St", city: "Santa Cruz", state: "CA", postal: "95064", country: "USA" } },
    ],
    error: null,
  });
  const select = jest.fn().mockReturnValue({ in: inFilter });
  const from = jest.fn().mockReturnValue({ select });
  const fetchMock = jest.fn().mockImplementation((input: RequestInfo | URL) => {
    const street = new URL(String(input)).searchParams.get("street");
    const coordinates: Record<string, [string, string]> = {
      "1 Main St": ["38.4", "-121.6"],
      "405 Hilgard Ave": ["34.07", "-118.44"],
      "1156 High St": ["36.99", "-122.06"],
    };
    const [lat, lon] = coordinates[street?.trim() ?? ""] ?? ["32.88", "-117.23"];
    return Promise.resolve({
      ok: true,
      json: async () => [{ lat, lon }],
    });
  });
  global.fetch = fetchMock as typeof fetch;
  jest.mocked(createAdminClient).mockReturnValue({ rpc, from } as never);

  await expect(getTraceMapStops(itemId)).resolves.toEqual({
    unresolvedAddressCount: 0,
    stops: [
    { id: "truck-trip-1", tripId: "trip-1", label: "Davis Hub", latitude: 38.4, longitude: -121.6, recordedAt: "2026-10-22T20:00:00Z" },
    { id: "truck-trip-2", tripId: "trip-2", label: "Davis Hub Annex", latitude: 38.4, longitude: -121.6, recordedAt: "2026-10-23T21:00:00Z" },
    { id: "truck-trip-3", tripId: "trip-3", label: "UCLA", latitude: 34.07, longitude: -118.44, recordedAt: "2026-10-24T21:00:00Z" },
    { id: "truck-trip-4", tripId: "trip-4", label: "UCSC", latitude: 36.99, longitude: -122.06, recordedAt: "2026-10-25T21:00:00Z" },
    ],
  });
  expect(rpc).toHaveBeenCalledWith("trace_stops", { p_item_id: itemId });
  expect(from).toHaveBeenCalledWith("items");
  expect(inFilter).toHaveBeenCalledWith("id", ["truck-1", "truck-2", "truck-3", "truck-4"]);
  expect(fetchMock).toHaveBeenCalledTimes(3);
  const requestedUrl = new URL(String(fetchMock.mock.calls[0][0]));
  expect(requestedUrl.searchParams.get("street")).toBe("1 Main St");
  expect(fetchMock.mock.calls[0][1]).toEqual(
    expect.objectContaining({ headers: { "User-Agent": expect.any(String) } })
  );
});

it("uses the truck field definition's Location Name key for map and journey labels", async () => {
  const rpc = jest.fn().mockResolvedValue({
    data: [
      {
        trip_id: "trip-1",
        trip_started_at: "2026-10-22T19:00:00Z",
        truck_item_id: "truck-1",
        id: "stop-1",
        label: "Old address label",
        latitude: 38.5,
        longitude: -121.5,
        recorded_at: "2026-10-22T20:00:00Z",
      },
    ],
    error: null,
  });
  const from = jest.fn((table: string) => ({
    select: () => ({
      in: async () => table === "items"
        ? {
            data: [{
              id: "truck-1",
              item_type_id: "truck-type",
              data: { site_name: "UC Merced", street: "5200 N Lake Rd", city: "Merced" },
            }],
            error: null,
          }
        : {
            data: [{ item_type_id: "truck-type", key: "site_name", label: "Location Name" }],
            error: null,
          },
    }),
  }));
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => [{ lat: "37.36", lon: "-120.42" }],
  }) as typeof fetch;
  jest.mocked(createAdminClient).mockReturnValue({ rpc, from } as never);

  const result = await getTraceMapStops(itemId);

  expect(result.stops[0]).toMatchObject({
    label: "UC Merced",
    latitude: 37.36,
    longitude: -120.42,
  });
  expect(from).toHaveBeenCalledWith("field_definitions");
});

it("surfaces errors from the trace-stops RPC", async () => {
  const rpc = jest.fn().mockResolvedValue({
    data: null,
    error: { message: "Database unavailable." },
  });
  jest.mocked(createAdminClient).mockReturnValue({ rpc } as never);

  await expect(getTraceMapStops(itemId)).rejects.toThrow("Database unavailable.");
});

it("keeps valid locations when one scanned truck item has no address", async () => {
  const rpc = jest.fn().mockResolvedValue({
    data: [
      { trip_id: "trip-1", trip_started_at: "2026-10-22T19:00:00Z", truck_item_id: "truck-1",
        id: "stop-1", label: "Missing address", latitude: 0, longitude: 0, recorded_at: "2026-10-22T20:00:00Z" },
      { trip_id: "trip-2", trip_started_at: "2026-10-23T19:00:00Z", truck_item_id: "truck-2",
        id: "stop-2", label: "Valid address", latitude: 0, longitude: 0, recorded_at: "2026-10-23T20:00:00Z" },
    ],
    error: null,
  });
  const inFilter = jest.fn().mockResolvedValue({
    data: [
      { id: "truck-1", data: { location: "No address" } },
      { id: "truck-2", data: { location: "Davis Hub", street: "1 Main St", city: "Davis", state: "CA" } },
    ],
    error: null,
  });
  const from = jest.fn().mockReturnValue({ select: jest.fn().mockReturnValue({ in: inFilter }) });
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => [{ lat: "38.4", lon: "-121.6" }],
  }) as typeof fetch;
  jest.mocked(createAdminClient).mockReturnValue({ rpc, from } as never);
  const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});

  await expect(getTraceMapStops(itemId)).resolves.toEqual({
    unresolvedAddressCount: 1,
    stops: [
      {
        id: "truck-trip-2",
        tripId: "trip-2",
        label: "Davis Hub",
        latitude: 38.4,
        longitude: -121.6,
        recordedAt: "2026-10-23T20:00:00Z",
      },
    ],
  });
  expect(consoleError).toHaveBeenCalledWith(
    "Geocoding a scanned truck address failed.",
    expect.objectContaining({ message: "A scanned truck item is missing its address." })
  );
});
