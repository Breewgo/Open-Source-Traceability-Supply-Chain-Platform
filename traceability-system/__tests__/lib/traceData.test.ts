import type { SupabaseClient } from "@supabase/supabase-js";
import { deleteTraceInstance, fetchTraceEvents, fetchTraceTypes, newTraceTypeDraft, removeTraceType, saveTraceType,
  subscribeToTraceData, traceEventsCsv, traceItemLabel } from "@/lib/traceData";
import { harvest, traceEvent } from "../helpers/traceFixtures";

const fake = (data: unknown = null, error: { message: string; code?: string } | null = null) => {
  const rpc = jest.fn().mockResolvedValue({ data, error });
  return { client: { rpc } as unknown as SupabaseClient, rpc };
};

it("creates distinct draft identities and sends only the trimmed name and parent type", async () => {
  const first = newTraceTypeDraft();
  expect(first).toEqual({ id: expect.any(String), name: "", parent_type_id: "" });
  expect(newTraceTypeDraft().id).not.toBe(first.id);
  const { client, rpc } = fake(harvest);
  expect(await saveTraceType(client, { ...harvest, name: " Harvest " })).toEqual(harvest);
  expect(rpc).toHaveBeenCalledWith("create_trace_type", {
    p_id: harvest.id, p_name: "Harvest", p_parent_type_id: harvest.parent_type_id,
  });
  await removeTraceType(client, harvest.id);
  expect(rpc).toHaveBeenLastCalledWith("remove_trace_type", { p_id: harvest.id });
});

it("reports duplicate names separately from identity conflicts", async () => {
  await expect(saveTraceType(fake(null, { code: "23505", message: 'duplicate key "trace_types_company_name"' }).client, harvest))
    .rejects.toThrow("A trace with this name already exists.");
  await expect(saveTraceType(fake(null, { code: "23505", message: "id already used" }).client, harvest))
    .rejects.toThrow("id already used");
});

it("deletes by trace instance ID", async () => {
  const { client, rpc } = fake();
  await expect(deleteTraceInstance(client, traceEvent().link_id)).resolves.toBeUndefined();
  expect(rpc).toHaveBeenCalledWith("delete_trace_instance", { p_link_id: traceEvent().link_id });
});

it("reads dynamic trace types and rejects malformed responses", async () => {
  const { client, rpc } = fake([harvest]);
  expect(await fetchTraceTypes(client)).toEqual([harvest]);
  expect(rpc).toHaveBeenCalledWith("list_trace_types");
  await expect(fetchTraceTypes(fake(null).client)).rejects.toThrow("invalid trace types");
});

it("follows every page, then sorts by event time with an identity tie-breaker", async () => {
  const a = traceEvent({ link_id: "a", linked_at: "2026-11-01T00:00:00Z" });
  const b = traceEvent({ link_id: "b", linked_at: "2026-11-03T00:00:00Z" });
  const c = traceEvent({ link_id: "c", linked_at: "2026-11-03T00:00:00Z" });
  const { client, rpc } = fake([]);
  rpc.mockResolvedValueOnce({ data: [a, b], error: null }).mockResolvedValueOnce({ data: [c], error: null });
  expect(await fetchTraceEvents(client)).toEqual([b, c, a]);
  expect(rpc.mock.calls).toEqual([
    ["list_trace_data", { p_after: null, p_limit: 200 }],
    ["list_trace_data", { p_after: "b", p_limit: 200 }],
    ["list_trace_data", { p_after: "c", p_limit: 200 }],
  ]);
});

it.each([null, [{ link_id: 12 }], [traceEvent({ link_id: "b" }), traceEvent({ link_id: "a" })]])(
  "rejects invalid or non-progressing record pages %p", async (rows) => {
    await expect(fetchTraceEvents(fake(rows).client)).rejects.toThrow(/invalid trace records|out of order/);
  },
);

it.each([fetchTraceTypes, fetchTraceEvents, (client: SupabaseClient) => saveTraceType(client, harvest),
  (client: SupabaseClient) => removeTraceType(client, harvest.id),
  (client: SupabaseClient) => deleteTraceInstance(client, traceEvent().link_id)])("propagates database and network errors", async (run) => {
  await expect(run(fake(null, { message: "Denied" }).client)).rejects.toThrow("Denied");
  const { client, rpc } = fake();
  rpc.mockRejectedValue(new Error("Offline"));
  await expect(run(client)).rejects.toThrow("Offline");
});

it("subscribes to link/type changes with a fresh topic and releases its channel", () => {
  const channel = { on: jest.fn().mockReturnThis(), subscribe: jest.fn().mockReturnThis() };
  const client = { channel: jest.fn(() => channel), removeChannel: jest.fn() } as unknown as SupabaseClient;
  const change = jest.fn();
  const status = jest.fn();
  const stop = subscribeToTraceData(client, change, status);
  subscribeToTraceData(client, change, status);
  expect((client.channel as jest.Mock).mock.calls[0][0]).not.toBe((client.channel as jest.Mock).mock.calls[1][0]);
  expect(channel.on).toHaveBeenCalledWith("postgres_changes", { event: "*", schema: "public", table: "links" }, change);
  expect(channel.on).toHaveBeenCalledWith("postgres_changes", { event: "*", schema: "public", table: "trace_types" }, change);
  expect(channel.subscribe).toHaveBeenCalledWith(status);
  stop();
  expect(client.removeChannel).toHaveBeenCalledWith(channel);
});

it("exports one row per child with full identities, notes, location and safe spreadsheet cells", () => {
  const event = traceEvent({ actor_name: '=HYPERLINK("bad")', location_name: "\tFarm",
    location_id: "location", children: [{ id: "c1", type_name: "Bin" }, { id: "c2", type_name: "Bin" }] });
  const csv = traceEventsCsv([event, traceEvent({ trace_type_id: null })], [harvest]);
  expect(csv.startsWith("\uFEFF")).toBe(true);
  expect(csv.split("\r\n")).toHaveLength(4);
  expect(csv).toContain('"Harvest","Field"');
  expect(csv).toContain(event.parent_item_id);
  expect(csv).toContain("'=HYPERLINK");
  expect(csv).toContain("'\tFarm");
  expect(csv).toContain('"Uncategorized"');
  expect(csv).toContain('"{""note"":""Morning harvest""}"');
  expect(traceItemLabel(event.parent)).toBe("Field 00000001");
});
