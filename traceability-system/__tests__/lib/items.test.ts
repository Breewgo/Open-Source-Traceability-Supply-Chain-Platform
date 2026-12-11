import { fetchFieldDefinitions, fetchItemTypes, registerItem, traceUrl, validateItemData, type FieldDefinition } from "@/lib/items";

const defs: FieldDefinition[] = [
  { key: "harvest_date", label: "Harvest Date", field_type: "date", options: [], required: true, is_public: true },
  { key: "weight_lbs", label: "Weight (lbs)", field_type: "number", options: [], required: false, is_public: false },
  { key: "variety", label: "Variety", field_type: "select", options: ["Wonderful", "Granada"], required: false, is_public: true },
  { key: "note", label: "Note", field_type: "text", options: [], required: false, is_public: false },
];

describe("validateItemData", () => {
  it("converts valid values to their types", () => {
    const { errors, data } = validateItemData(defs, { harvest_date: "2026-10-01", weight_lbs: " 850.5 ", variety: "Granada", note: "row 4" });
    expect(errors).toEqual({});
    expect(data).toEqual({ harvest_date: "2026-10-01", weight_lbs: 850.5, variety: "Granada", note: "row 4" });
  });

  it("reports missing required fields and bad values", () => {
    const { errors } = validateItemData(defs, { weight_lbs: "heavy", variety: "Parfianka" });
    expect(errors).toEqual({
      harvest_date: "Harvest Date is required.",
      weight_lbs: "Weight (lbs) must be a number.",
      variety: "Pick a Variety.",
    });
  });

  it("rejects dates that aren't YYYY-MM-DD", () => {
    expect(validateItemData(defs, { harvest_date: "10/01/2026" }).errors.harvest_date).toMatch(/must be a date/);
  });

  it("leaves out empty optional fields", () => {
    expect(validateItemData(defs, { harvest_date: "2026-10-01", note: "   " }).data).toEqual({ harvest_date: "2026-10-01" });
  });

  it("omits blank optional addresses and validates a stop name without an address", () => {
    const address: FieldDefinition = { key: "yard", label: "Parking Yard", field_type: "address",
      options: [], required: false, is_public: false };
    expect(validateItemData([address], { yard: { street: " " } })).toEqual({ data: {}, errors: {} });
    expect(validateItemData([address], { yard: { name: "Depot" } })).toEqual({
      data: {}, errors: { yard: "Enter an address for Parking Yard." },
    });
  });
});

function chainClient(result: { data?: unknown; error?: { message: string } | null }) {
  const calls: unknown[][] = [];
  const chain: Record<string, (...a: unknown[]) => unknown> = {};
  for (const m of ["select", "eq", "order"]) chain[m] = (...a) => (calls.push([m, ...a]), m === "order" ? Promise.resolve({ data: result.data, error: result.error ?? null }) : chain);
  chain.insert = (row) => (calls.push(["insert", row]), Promise.resolve({ error: result.error ?? null }));
  return { calls, from: (t: string) => (calls.push(["from", t]), chain) } as never as { calls: unknown[][]; from: never };
}

describe("database helpers", () => {
  it("lists item types by name", async () => {
    const client = chainClient({ data: [{ id: "t1", name: "Bin" }] });
    expect(await fetchItemTypes(client)).toEqual([{ id: "t1", name: "Bin" }]);
    expect(client.calls).toEqual([["from", "item_types"], ["select", "id, name"], ["order", "name"]]);
  });

  it("loads a type's fields in order", async () => {
    const client = chainClient({ data: defs });
    expect(await fetchFieldDefinitions(client, "t1")).toBe(defs);
    expect(client.calls).toContainEqual(["eq", "item_type_id", "t1"]);
    expect(client.calls).toContainEqual(["order", "sort_order"]);
  });

  it("throws Supabase's message", async () => {
    await expect(fetchItemTypes(chainClient({ error: { message: "JWT expired" } }))).rejects.toThrow("JWT expired");
    await expect(fetchFieldDefinitions(chainClient({ error: { message: "nope" } }), "t")).rejects.toThrow("nope");
  });

  it("registers an item with a device-made id and the user's company", async () => {
    const client = chainClient({});
    const id = await registerItem(client, { itemTypeId: "t1", data: { a: 1 }, userId: "u1", companyId: "c1" });
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(client.calls).toContainEqual(["insert", { id, company_id: "c1", item_type_id: "t1", data: { a: 1 }, created_by: "u1" }]);
  });

  it("surfaces an insert error", async () => {
    const client = chainClient({ error: { message: "new row violates row-level security policy" } });
    await expect(registerItem(client, { itemTypeId: "t", data: {}, userId: "u", companyId: "c" })).rejects.toThrow(/row-level/);
  });
});

it("builds the consumer URL the QR code holds", () => {
  expect(traceUrl("https://fruit.example.com/", "abc")).toBe("https://fruit.example.com/trace/abc");
});
