import { POST } from "@/app/api/trace/coordinates/route";
import { geocodeAddress } from "@/lib/geocodeAddress";
import { createAdminClient } from "@/lib/supabaseAdmin";

jest.mock("@/lib/geocodeAddress", () => ({ geocodeAddress: jest.fn() }));
jest.mock("@/lib/supabaseAdmin", () => ({
  bearerToken: (request: Request) => {
    const authorization = request.headers.get("authorization") ?? "";
    return authorization.startsWith("Bearer ") ? authorization.slice(7) : null;
  },
  createAdminClient: jest.fn(),
}));

const TRUCK_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

function mockAdmin({
  profile = { company_id: "company-1", role: "employee", removed_at: null },
  truck = { data: { receiving_gate: { street: "1 Main St", city: "Davis" } }, item_type_id: "truck-type" },
  itemType = { name: "Truck" },
  fields = [{ key: "receiving_gate", label: "Where we unload" }],
}: {
  profile?: unknown;
  truck?: unknown;
  itemType?: unknown;
  fields?: unknown;
} = {}) {
  const rows = new Map([
    ["profiles", profile],
    ["items", truck],
    ["item_types", itemType],
    ["field_definitions", fields],
  ]);
  const from = jest.fn((table: string) => {
    const query = {
      select: jest.fn(),
      eq: jest.fn(),
      maybeSingle: jest.fn().mockResolvedValue({ data: rows.get(table), error: null }),
      then(resolve: (result: { data: unknown; error: null }) => unknown) {
        return Promise.resolve({ data: rows.get(table), error: null }).then(resolve);
      },
    };
    query.select.mockReturnValue(query);
    query.eq.mockReturnValue(query);
    return query;
  });
  const admin = {
    auth: { getUser: jest.fn().mockResolvedValue({ data: { user: { id: "user-1" } }, error: null }) },
    from,
  };
  jest.mocked(createAdminClient).mockReturnValue(admin as never);
  return admin;
}

function request(body: unknown, token = "access-token") {
  return new Request("http://localhost/api/trace/coordinates", {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  jest.clearAllMocks();
});

it("geocodes the current address of a truck in the caller's company", async () => {
  const admin = mockAdmin();
  jest.mocked(geocodeAddress).mockResolvedValue({ latitude: 38.5, longitude: -121.4 });

  const response = await POST(request({ truckItemId: TRUCK_ID }));

  expect(response.status).toBe(200);
  await expect(response.json()).resolves.toEqual({ latitude: 38.5, longitude: -121.4, label: "Davis" });
  expect(admin.from).toHaveBeenCalledWith("items");
  expect(admin.from).toHaveBeenCalledWith("field_definitions");
  const fieldQuery = admin.from.mock.results[admin.from.mock.calls.findIndex(([table]) => table === "field_definitions")].value;
  expect(fieldQuery.eq).toHaveBeenCalledWith("field_type", "address");
  expect(geocodeAddress).toHaveBeenCalledWith({ street: "1 Main St", city: "Davis" });
});

it("uses the explicitly selected field when a truck has multiple addresses", async () => {
  const receiving = { name: "Receiving", street: "100 Main St", city: "Davis" };
  const yard = { city: "Sacramento", postal: "95814" };
  mockAdmin({
    truck: { data: { receiving, yard, other_field: { city: "Merced" } }, item_type_id: "truck-type" },
    fields: [{ key: "receiving", label: "Gate" }, { key: "yard", label: "Overnight parking" }],
  });
  jest.mocked(geocodeAddress).mockResolvedValue({ latitude: 38.6, longitude: -121.5 });
  expect((await POST(request({ truckItemId: TRUCK_ID }))).status).toBe(400);
  expect((await POST(request({ truckItemId: TRUCK_ID, addressKey: "other_field" }))).status).toBe(400);
  expect(geocodeAddress).not.toHaveBeenCalled();
  const response = await POST(request({ truckItemId: TRUCK_ID, addressKey: "yard" }));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ latitude: 38.6, longitude: -121.5, label: "Sacramento" });
  expect(jest.mocked(geocodeAddress).mock.calls).toEqual([[yard]]);
});

it("returns a geocoding failure for a known address without exposing upstream errors", async () => {
  mockAdmin();
  jest.mocked(geocodeAddress).mockRejectedValue(new Error("Geocoder unavailable"));
  const log = jest.spyOn(console, "error").mockImplementation(() => {});
  const response = await POST(request({ truckItemId: TRUCK_ID, addressKey: "receiving_gate" }));
  expect(response.status).toBe(502);
  expect(await response.json()).toEqual({ message: "Coordinates could not be found for this stop." });
  log.mockRestore();
});

it("does not geocode a truck outside the caller's company", async () => {
  mockAdmin({ truck: null });

  const response = await POST(request({ truckItemId: TRUCK_ID }));

  expect(response.status).toBe(404);
  expect(geocodeAddress).not.toHaveBeenCalled();
});

it("requires a signed-in caller", async () => {
  const admin = mockAdmin();

  const response = await POST(request({ truckItemId: TRUCK_ID }, ""));

  expect(response.status).toBe(401);
  expect(admin.auth.getUser).not.toHaveBeenCalled();
});
