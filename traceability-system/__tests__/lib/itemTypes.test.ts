import {
  blankField,
  isReservedKey,
  listItemTypes,
  newItemTypeDraft,
  parseOptions,
  saveItemType,
  toFieldDefinition,
  toKey,
  validateItemType,
  type ItemTypeDraft,
} from "@/lib/itemTypes";
import { fieldValue, validateItemData } from "@/lib/items";

const field = (label: string, extra: Partial<ReturnType<typeof blankField>> = {}) => ({ ...blankField(), label, ...extra });

it("turns labels into stable keys", () => {
  expect(toKey("Harvest Date")).toBe("harvest_date");
  expect(toKey("  Weight (lbs) ")).toBe("weight_lbs");
  expect(toKey("Batch #")).toBe("batch");
  expect(toKey("2nd Wash")).toBe("f_2nd_wash");
  expect(toKey("!!!")).toBe("");
  expect(toKey("x".repeat(80))).toHaveLength(40);
});

it("parses dropdown choices, dropping blanks and repeats", () => {
  expect(parseOptions(" Wonderful, Granada,, Wonderful ,Parfianka")).toEqual(["Wonderful", "Granada", "Parfianka"]);
});

it("previews a field the way the registration form will show it", () => {
  expect(toFieldDefinition(field("Machine", { field_type: "select", optionsText: "A, B", required: true }))).toEqual({
    key: "machine",
    label: "Machine",
    field_type: "select",
    options: ["A", "B"],
    required: true,
    is_public: false,
  });
  const blank = toFieldDefinition(blankField());
  expect(blank.label).toBe("Untitled field");
  expect(blank.key).toMatch(/^[0-9a-f-]{36}$/); // its row id until it has a label
  // A saved field keeps its key even if relabelled.
  expect(toFieldDefinition({ ...field("Picked On"), id: "f1", key: "harvest_date" }).key).toBe("harvest_date");
});

describe("validateItemType", () => {
  const ok: ItemTypeDraft = { ...newItemTypeDraft(), name: "Bin", fields: [field("Harvest Date")] };

  it("accepts a valid type", () => {
    expect(validateItemType(ok)).toEqual({});
  });

  it("flags each problem where it happens", () => {
    const empty = field("");
    const symbols = field("???");
    const a = field("Notes");
    const dup = field("notes");
    const dropdown = field("Variety", { field_type: "select", optionsText: " , " });
    const errs = validateItemType({ ...newItemTypeDraft(), name: " ", fields: [empty, symbols, a, dup, dropdown] });
    expect(errs).toEqual({
      name: "Give the item type a name.",
      [empty.localId]: "Give this field a label.",
      [symbols.localId]: "Use at least one letter or number in the label.",
      [dup.localId]: "Two fields have the same name.",
      [dropdown.localId]: "A dropdown needs at least one option.",
    });
  });

  it("refuses field names every JavaScript object already has", () => {
    const ctor = field("Constructor");

    expect(validateItemType({ ...ok, fields: [ctor] })[ctor.localId]).toBe(
      '"Constructor" can\'t be used as a field name. Try something more specific, like "Constructor Name".'
    );
    expect(validateItemType({ ...ok, fields: [field("Constructor Name")] })).toEqual({});
    expect(isReservedKey("constructor")).toBe(true);
    expect(isReservedKey("tostring")).toBe(false); // keys are lowercase, so only exact matches matter
  });

  it("needs a field, a short name, and can't contain itself", () => {
    expect(validateItemType({ ...ok, fields: [] }).form).toBe("Add at least one field.");
    expect(validateItemType({ ...ok, name: "x".repeat(61) }).name).toMatch(/under 60/);
    expect(validateItemType({ ...ok, childTypeId: "t1" }, "t1").name).toMatch(/contain itself/);
    expect(validateItemType({ ...ok, name: " bin " }, undefined, ["Truck", "Bin"]).name).toBe('An item type called "Bin" already exists.');
  });
});

it("lists types with their fields in order and item counts", async () => {
  const rows = [
    {
      id: "t1",
      name: "Bin",
      child_type_id: null,
      field_definitions: [
        { id: "f2", key: "weight_lbs", label: "Weight", field_type: "number", required: false, is_public: false, sort_order: 1 },
        { id: "f1", key: "harvest_date", label: "Harvest Date", field_type: "date", required: true, is_public: true, sort_order: 0 },
      ],
      items: [{ count: 3 }],
    },
    { id: "t2", name: "Truck", child_type_id: "t1", field_definitions: null, items: null },
  ];
  let selected = "";
  const client = {
    from: () => ({
      select: (cols: string) => ((selected = cols), { order: async () => ({ data: rows, error: null }) }),
    }),
  };
  const types = await listItemTypes(client as never);
  expect(selected).toMatch(/field_definitions\(id, key, .*\), items\(count\)/);
  expect(types[0]).toMatchObject({ id: "t1", itemCount: 3, childTypeId: null });
  expect(types[0].fields.map(({ key, label }) => [key, label])).toEqual([["harvest_date", "Harvest Date"], ["weight_lbs", "Weight"]]);
  expect(types[1]).toMatchObject({ fields: [], itemCount: 0, childTypeId: "t1" });

  const failing = { from: () => ({ select: () => ({ order: async () => ({ data: null, error: { message: "JWT expired" } }) }) }) };
  await expect(listItemTypes(failing as never)).rejects.toThrow("JWT expired");
});

it("saves the whole type in one call, with stable ids for retries", async () => {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const client = { rpc: async (fn: string, args: Record<string, unknown>) => (calls.push({ fn, args }), { error: null }) };
  const saved = { ...field("Picked On"), id: "f1", key: "harvest_date", field_type: "date" as const };
  const added = field("Variety", { field_type: "select", optionsText: "Wonderful, Granada", is_public: true });
  const draft: ItemTypeDraft = { id: "t1", name: "  Bin ", childTypeId: "truck", fields: [added, saved] };

  await saveItemType(client as never, "co-1", draft);
  await saveItemType(client as never, "co-1", draft);
  expect(calls[0]).toEqual({
    fn: "save_item_type",
    args: {
      p_id: "t1",
      p_company_id: "co-1",
      p_name: "Bin",
      p_child_type_id: "truck",
      p_fields: [
        { id: added.localId, key: "variety", label: "Variety", field_type: "select", options: ["Wonderful", "Granada"], required: false, is_public: true },
        { id: "f1", key: "harvest_date", label: "Picked On", field_type: "date", options: [], required: false, is_public: false },
      ],
    },
  });
  expect(calls[1]).toEqual(calls[0]); // a retry sends exactly the same save
});

it("turns database errors into messages people understand", async () => {
  const failing = (error: { code?: string; message: string }) => ({ rpc: async () => ({ error }) });
  const draft: ItemTypeDraft = { ...newItemTypeDraft(), name: "Bin", fields: [field("Notes")] };
  const save = (error: { code?: string; message: string }) => saveItemType(failing(error) as never, "co-1", draft);
  await expect(save({ code: "23505", message: 'duplicate key value violates unique constraint "item_types_company_name_ci"' })).rejects.toThrow(
    'An item type called "Bin" already exists.'
  );
  await expect(save({ code: "23505", message: "field_definitions_item_type_id_key_key" })).rejects.toThrow("Two fields have the same name.");
  await expect(save({ code: "42501", message: "rls" })).rejects.toThrow("Only admins can change item types.");
  await expect(save({ code: "23514", message: "check" })).rejects.toThrow(/isn't allowed/);
  await expect(save({ message: "TypeError: Failed to fetch" })).rejects.toThrow(/Couldn't reach the server.*won't save twice/);
  await expect(save({ message: "something else" })).rejects.toThrow("something else");
});

it('reads a field keyed "constructor" as empty instead of crashing', () => {
  const def = { key: "constructor", label: "Constructor", field_type: "text" as const, options: [], required: true, is_public: false };
  expect(fieldValue({}, "constructor")).toBe("");
  expect(fieldValue({ constructor: "Acme" } as Record<string, string>, "constructor")).toBe("Acme");
  expect(validateItemData([def], {})).toEqual({ errors: { constructor: "Constructor is required." }, data: {} });
});
