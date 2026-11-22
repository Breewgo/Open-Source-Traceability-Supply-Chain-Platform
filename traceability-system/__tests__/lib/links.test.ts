import type { SupabaseClient } from "@supabase/supabase-js";
import {
  fetchItemLinks, fetchLink, listLocations, newLinkDraft, newLocationDraft, saveLink, saveLocation,
  type ItemLink,
} from "@/lib/links";

const PARENT = "ffffffff-0000-4000-8000-000000000001";
const CHILD = "bbbbbbbb-0000-4000-8000-000000000001";
const LINK = "aaaaaaaa-0000-4000-8000-000000000001";
const LOCATION = "cccccccc-0000-4000-8000-000000000001";
const event = {
  link_id: LINK, parent_item_id: PARENT, child_item_ids: [CHILD],
  location_id: LOCATION, details: { temperature: 12 }, linked_at: "2026-11-01T18:15:00.000Z",
};
const saved: ItemLink = { ...event, linked_by: "employee-id", child_count: 1, synced_at: "2026-11-02T18:15:00Z" };
const location = { location_id: LOCATION, name: "Orchard", location_type: "farm", address: "123 Farm Rd" };

function fake(data: unknown = null, error: { message: string } | null = null) {
  const rpc = jest.fn().mockResolvedValue({ data, error });
  const order = jest.fn().mockResolvedValue({ data, error });
  const select = jest.fn(() => ({ order }));
  const from = jest.fn(() => ({ select }));
  const client = { rpc, from } as unknown as SupabaseClient;
  return { client, rpc, order, select, from };
}

it("makes a reusable draft with the captured instant and a separate copy of child ids/details", () => {
  const children = [CHILD];
  const details = { measurements: [12, 13] };
  const now = new Date("2026-11-01T10:15:00-08:00");
  const draft = newLinkDraft({ parentItemId: PARENT, childItemIds: children, locationId: LOCATION, details, now });
  children.push(PARENT);
  details.measurements.push(99);
  now.setFullYear(2030);
  expect(draft).toEqual({ ...event, link_id: expect.any(String), details: { measurements: [12, 13] } });
  expect(draft.link_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

it("defaults an event to no location and empty details, with a new identity for each event", () => {
  const first = newLinkDraft({ parentItemId: PARENT, childItemIds: [CHILD] });
  const second = newLinkDraft({ parentItemId: PARENT, childItemIds: [CHILD] });
  expect(first.location_id).toBeNull();
  expect(first.details).toEqual({});
  expect(Number.isNaN(Date.parse(first.linked_at))).toBe(false);
  expect(first.link_id).not.toBe(second.link_id);
});

it("sends the captured draft on every save, leaving actor/count/sync time to the server", async () => {
  const { client, rpc } = fake(saved);
  expect(await saveLink(client, event)).toEqual(saved);
  expect(await saveLink(client, event)).toEqual(saved);
  const args = {
    p_link_id: LINK, p_parent_item_id: PARENT, p_child_item_ids: [CHILD],
    p_location_id: LOCATION, p_details: { temperature: 12 }, p_linked_at: event.linked_at,
  };
  expect(rpc.mock.calls).toEqual([["create_link", args], ["create_link", args]]);
});

it("reads a link and preserves the database's absent-link result", async () => {
  const { client, rpc } = fake(saved);
  expect(await fetchLink(client, LINK)).toEqual(saved);
  expect(rpc).toHaveBeenCalledWith("get_link", { p_link_id: LINK });
  rpc.mockResolvedValue({ data: null, error: null });
  expect(await fetchLink(client, LINK)).toBeNull();
});

it("routes named trace instances through the checked wrapper while preserving their draft on retry", async () => {
  const draft = newLinkDraft({ parentItemId: PARENT, childItemIds: [CHILD], traceTypeId: "trace-type" });
  expect(draft.trace_type_id).toBe("trace-type");
  const { client, rpc } = fake(saved);
  await saveLink(client, draft);
  await saveLink(client, draft);
  expect(rpc.mock.calls[0]).toEqual(["create_trace_link", {
    p_trace_type_id: "trace-type", p_link_id: draft.link_id, p_parent_item_id: PARENT,
    p_child_item_ids: [CHILD], p_location_id: null, p_details: {}, p_linked_at: draft.linked_at,
  }]);
  expect(rpc.mock.calls[1]).toEqual(rpc.mock.calls[0]);
});

it("retrieves an item's events in the order supplied by the database", async () => {
  const { client, rpc } = fake([saved]);
  expect(await fetchItemLinks(client, CHILD)).toEqual([saved]);
  expect(rpc).toHaveBeenCalledWith("get_item_links", { p_item_id: CHILD });
});

it("makes locations with device ids and optional type/address", () => {
  const draft = newLocationDraft("Orchard");
  expect(draft).toEqual({ location_id: expect.any(String), name: "Orchard", location_type: null, address: null });
  expect(newLocationDraft("Orchard").location_id).not.toBe(draft.location_id);
  expect(newLocationDraft("Orchard", "farm", "123 Farm Rd")).toEqual({ ...location, location_id: expect.any(String) });
});

it("saves locations without letting the caller choose a company", async () => {
  const { client, rpc } = fake(location);
  expect(await saveLocation(client, location)).toEqual(location);
  expect(rpc).toHaveBeenCalledWith("create_location", {
    p_location_id: LOCATION, p_name: "Orchard", p_location_type: "farm", p_address: "123 Farm Rd",
  });
});

it("selects only the ERD location fields and asks for name order", async () => {
  const { client, from, select, order } = fake([location]);
  expect(await listLocations(client)).toEqual([location]);
  expect(from).toHaveBeenCalledWith("locations");
  expect(select).toHaveBeenCalledWith("location_id, name, location_type, address");
  expect(order).toHaveBeenCalledWith("name");
});

it.each([
  { name: "save a link", run: (client: SupabaseClient) => saveLink(client, event) },
  { name: "fetch a link", run: (client: SupabaseClient) => fetchLink(client, LINK) },
  { name: "fetch item links", run: (client: SupabaseClient) => fetchItemLinks(client, CHILD) },
  { name: "save a location", run: (client: SupabaseClient) => saveLocation(client, location) },
  { name: "list locations", run: (client: SupabaseClient) => listLocations(client) },
])("propagates database errors when trying to $name", async ({ run }) => {
  await expect(run(fake(null, { message: "Database unavailable" }).client)).rejects.toThrow("Database unavailable");
});

it("propagates a rejected request and leaves the draft available for a retry", async () => {
  const { client, rpc } = fake(saved);
  rpc.mockRejectedValueOnce(new Error("Connection lost"));
  await expect(saveLink(client, event)).rejects.toThrow("Connection lost");
  expect(await saveLink(client, event)).toEqual(saved);
  expect(rpc.mock.calls[0]).toEqual(rpc.mock.calls[1]);
});

it("preserves database error codes for blocked-versus-retryable batch handling", async () => {
  const rpc = jest.fn().mockResolvedValue({ data: null, error: { code: "23505", message: "Already linked" } });
  await expect(saveLink({ rpc } as never, event, { userId: "employee", companyId: "company" }))
    .rejects.toMatchObject({ code: "23505", message: "Already linked" });
});
