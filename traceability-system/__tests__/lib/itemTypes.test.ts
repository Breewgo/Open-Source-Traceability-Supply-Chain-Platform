import {
  blankField,
  listItemTypes,
  parseOptions,
  toFieldDefinition,
  toKey,
  updateItemType,
  validateItemType,
  type ItemTypeDraft,
} from "@/lib/itemTypes";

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
  expect(blank.key).toMatch(/^new-/);
  // A saved field keeps its key even if relabelled.
  expect(toFieldDefinition({ ...field("Picked On"), id: "f1", key: "harvest_date" }).key).toBe("harvest_date");
});

describe("validateItemType", () => {
  const ok: ItemTypeDraft = { name: "Bin", childTypeId: null, fields: [field("Harvest Date")] };

  it("accepts a valid type", () => {
    expect(validateItemType(ok)).toEqual({});
  });

  it("flags each problem where it happens", () => {
    const empty = field("");
    const symbols = field("???");
    const a = field("Notes");
    const dup = field("notes");
    const dropdown = field("Variety", { field_type: "select", optionsText: " , " });
    const errs = validateItemType({ name: " ", childTypeId: null, fields: [empty, symbols, a, dup, dropdown] });
    expect(errs).toEqual({
      name: "Give the item type a name.",
      [empty.localId]: "Give this field a label.",
      [symbols.localId]: "Use at least one letter or number in the label.",
      [dup.localId]: "Two fields have the same name.",
      [dropdown.localId]: "A dropdown needs at least one option.",
    });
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
        { id: "f2", label: "Weight", field_type: "number", required: false, is_public: false, sort_order: 1 },
        { id: "f1", label: "Harvest Date", field_type: "date", required: true, is_public: true, sort_order: 0 },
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
  expect(selected).toMatch(/field_definitions\(.*\), items\(count\)/);
  expect(types[0]).toMatchObject({ id: "t1", itemCount: 3, childTypeId: null });
  expect(types[0].fields.map((f) => f.label)).toEqual(["Harvest Date", "Weight"]);
  expect(types[1]).toMatchObject({ fields: [], itemCount: 0, childTypeId: "t1" });

  const failing = { from: () => ({ select: () => ({ order: async () => ({ data: null, error: { message: "JWT expired" } }) }) }) };
  await expect(listItemTypes(failing as never)).rejects.toThrow("JWT expired");
});

it("stops an edit at the first failed step and explains it", async () => {
  const draft: ItemTypeDraft = { name: "Bin", childTypeId: null, fields: [{ ...field("Harvest"), id: "f1", key: "harvest" }] };
  const fails = (step: string, error: { code?: string; message: string }) => ({
    from: (table: string) => {
      const chain = {
        update: () => chain,
        delete: () => chain,
        insert: async () => ({ error: step === `${table}.insert` ? error : null }),
        eq: () => (table === "field_definitions" ? Promise.resolve({ error: step === "field_definitions.update" ? error : null }) : chain),
        in: async () => ({ error: step === "field_definitions.delete" ? error : null }),
        select: async () => ({ data: step === "item_types.update" ? null : [{ id: "t1" }], error: step === "item_types.update" ? error : null }),
      };
      return chain;
    },
  });
  const original = { ...draft, fields: [...draft.fields, { ...field("Old"), id: "f0", key: "old" }] };
  const withNew = { ...draft, fields: [...draft.fields, field("New")] };
  await expect(updateItemType(fails("item_types.update", { code: "23505", message: "dup" }) as never, "t1", draft, draft)).rejects.toThrow(
    'An item type called "Bin" already exists.'
  );
  await expect(updateItemType(fails("field_definitions.delete", { message: "boom" }) as never, "t1", draft, original)).rejects.toThrow("boom");
  await expect(updateItemType(fails("field_definitions.update", { code: "42501", message: "rls" }) as never, "t1", draft, draft)).rejects.toThrow(
    "Only admins can change item types."
  );
  await expect(updateItemType(fails("field_definitions.insert", { message: "bad" }) as never, "t1", withNew, draft)).rejects.toThrow("bad");
});
