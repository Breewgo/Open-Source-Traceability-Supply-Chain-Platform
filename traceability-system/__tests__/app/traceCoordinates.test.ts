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
  truck = { data: { street: "1 Main St", city: "Davis" }, item_type_id: "truck-type" },
  itemType = { name: "Truck" },
}: {
  profile?: unknown;
  truck?: unknown;
  itemType?: unknown;
} = {}) {
  const rows = new Map([
    ["profiles", profile],
    ["items", truck],
    ["item_types", itemType],
  ]);
  const from = jest.fn((table: string) => {
    const query = {
      select: jest.fn(),
      eq: jest.fn(),
      maybeSingle: jest.fn().mockResolvedValue({ data: rows.get(table), error: null }),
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
  await expect(response.json()).resolves.toEqual({ latitude: 38.5, longitude: -121.4 });
  expect(admin.from).toHaveBeenCalledWith("items");
  expect(geocodeAddress).toHaveBeenCalledWith({ street: "1 Main St", city: "Davis" });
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
