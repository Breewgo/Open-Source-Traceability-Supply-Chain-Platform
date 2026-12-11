import type { PGlite } from "@electric-sql/pglite";
import { blankField, deleteItemType, loadItemType, newItemTypeDraft, saveItemType, type ItemTypeDraft } from "@/lib/itemTypes";
import { fetchFieldDefinitions, registerItem } from "@/lib/items";
import { fetchTrace } from "@/lib/trace";
import { ADMIN_ID, COMPANY_ID, EMPLOYEE_ID, createDb } from "../helpers/pgdb";
import { pgliteRest } from "../helpers/pgliteRest";

// The form builder against the real schema and RLS (PGlite).
const BIN_TYPE = "00000000-0000-0000-0000-0000000000b1";
let db: PGlite;
beforeEach(async () => {
  db = await createDb();
}, 30000);
afterEach(() => db.close());

const admin = () => pgliteRest(db, ADMIN_ID) as never;
const employee = () => pgliteRest(db, EMPLOYEE_ID) as never;
const count = async (sql: string, params: unknown[] = []) => (await db.query<{ n: number }>(`select count(*)::int as n from ${sql}`, params)).rows[0].n;

const field = (label: string, extra: Partial<ReturnType<typeof blankField>> = {}) => ({ ...blankField(), label, ...extra });
const pressDraft = (): ItemTypeDraft => ({
  ...newItemTypeDraft(),
  name: "Press Run",
  childTypeId: BIN_TYPE,
  fields: [
    field("Press Date", { field_type: "date", required: true, is_public: true }),
    field("Machine", { field_type: "select", optionsText: "Press A, Press B" }),
    field("Yield (L)", { field_type: "number" }),
  ],
});

it("lets an admin create a type whose fields become the registration form", async () => {
  const draft = pressDraft();
  await saveItemType(admin(), COMPANY_ID, draft);
  const defs = await fetchFieldDefinitions(admin(), draft.id);
  expect(defs).toEqual([
    { key: "press_date", label: "Press Date", field_type: "date", options: [], required: true, is_public: true },
    { key: "machine", label: "Machine", field_type: "select", options: ["Press A", "Press B"], required: false, is_public: false },
    { key: "yield_l", label: "Yield (L)", field_type: "number", options: [], required: false, is_public: false },
  ]);
  // Employees can read it (they need the form) and register an item with it.
  expect(await fetchFieldDefinitions(employee(), draft.id)).toHaveLength(3);
  await registerItem(employee(), { itemTypeId: draft.id, data: { press_date: "2026-11-02" }, userId: EMPLOYEE_ID, companyId: COMPANY_ID });
});

it("won't let an employee create, change or delete item types", async () => {
  await expect(saveItemType(employee(), COMPANY_ID, pressDraft())).rejects.toThrow(/Only admins/);
  const original = (await loadItemType(employee(), BIN_TYPE))!;
  await expect(saveItemType(employee(), COMPANY_ID, { ...original, name: "Crate", fields: [] })).rejects.toThrow(/Only admins/);
  await expect(deleteItemType(employee(), BIN_TYPE, "Bin")).rejects.toThrow(/Only admins/);
  const bin = (await loadItemType(admin(), BIN_TYPE))!;
  expect(bin.name).toBe("Bin");
  expect(bin.fields).toHaveLength(3); // the employee's save removed nothing
});

it("stores an Address under its configured key and preserves it when the label changes", async () => {
  const objectType = { ...pressDraft(), fields: [field("Receiving gate", { field_type: "address" })] };
  const employeeAddress = { city: "Davis", postal: "05678" };
  const publicClient = pgliteRest(db, null) as never;
  await saveItemType(admin(), COMPANY_ID, objectType);
  const id = await registerItem(employee(), { itemTypeId: objectType.id,
    data: { receiving_gate: employeeAddress }, userId: EMPLOYEE_ID, companyId: COMPANY_ID });
  expect((await fetchTrace(publicClient, id))?.details).toEqual([]);
  const saved = (await loadItemType(admin(), objectType.id))!;
  await saveItemType(admin(), COMPANY_ID, { ...saved, fields: [{ ...saved.fields[0], label: "Delivery point", is_public: true }] });
  expect(await fetchFieldDefinitions(employee(), objectType.id)).toEqual([
    { key: "receiving_gate", label: "Delivery point", field_type: "address", options: [], required: false, is_public: true },
  ]);
  expect((await fetchTrace(publicClient, id))?.details).toEqual([{ label: "Delivery point", value: employeeAddress }]);
});

it("edits a type: renames, reorders, removes, re-adds and adds fields, keeping saved keys", async () => {
  const original = (await loadItemType(admin(), BIN_TYPE))!;
  expect(original.fields.map((f) => f.key)).toEqual(["harvest_date", "weight_lbs", "bin_name"]);
  const [harvest] = original.fields;

  await saveItemType(admin(), COMPANY_ID, {
    ...original,
    name: "Field Bin",
    fields: [
      field("Variety", { field_type: "select", optionsText: "Wonderful, Granada", is_public: true }),
      { ...harvest, label: "Picked On" }, // relabelled: key stays harvest_date
      field("Weight (lbs)", { field_type: "number" }), // removed and added back in the same save
    ],
  });

  const saved = (await loadItemType(admin(), BIN_TYPE))!;
  expect(saved.name).toBe("Field Bin");
  expect(saved.fields.map((f) => [f.key, f.label])).toEqual([
    ["variety", "Variety"],
    ["harvest_date", "Picked On"],
    ["weight_lbs", "Weight (lbs)"],
  ]);
  expect(saved.fields[1].id).toBe(harvest.id);
});

describe("regressions from review", () => {
  it("saves all or nothing: a failing step leaves the type exactly as it was", async () => {
    const original = (await loadItemType(admin(), BIN_TYPE))!;
    // Rename, drop a field, and add two new fields that clash: the clash is only
    // found at the very end, after the rename and the delete have already run.
    const broken: ItemTypeDraft = {
      ...original,
      name: "Renamed Bin",
      fields: [original.fields[0], { ...field("Notes"), key: "notes" }, { ...field("Notes 2"), key: "notes" }],
    };
    await expect(saveItemType(admin(), COMPANY_ID, broken)).rejects.toThrow("Two fields have the same name.");
    expect(await loadItemType(admin(), BIN_TYPE)).toEqual(original);
  });

  it("retrying a save whose reply was lost repeats it instead of failing or duplicating", async () => {
    const draft = pressDraft();
    await saveItemType(admin(), COMPANY_ID, draft); // reached the database, reply lost
    await saveItemType(admin(), COMPANY_ID, draft); // the user presses Save again
    expect(await count("item_types where name = 'Press Run'")).toBe(1);
    expect(await count("field_definitions where item_type_id = $1", [draft.id])).toBe(3);

    // Same for an edit retried after adding a field.
    const edited = { ...(await loadItemType(admin(), draft.id))!, fields: [...(await loadItemType(admin(), draft.id))!.fields] };
    edited.fields.push(field("Operator"));
    await saveItemType(admin(), COMPANY_ID, edited);
    await saveItemType(admin(), COMPANY_ID, edited);
    expect(await count("field_definitions where item_type_id = $1", [draft.id])).toBe(4);
  });

  it('refuses "Press Run" and "press run" from two builders that were already open', async () => {
    // Both builders loaded before either saved, so neither saw the other's name.
    await saveItemType(admin(), COMPANY_ID, pressDraft());
    await expect(saveItemType(admin(), COMPANY_ID, { ...pressDraft(), name: "press run" })).rejects.toThrow(
      'An item type called "press run" already exists.'
    );
    expect(await count("item_types where lower(name) = 'press run'")).toBe(1);
  });

  it('never stores a field keyed "constructor", even if the app check is skipped', async () => {
    const draft = { ...pressDraft(), fields: [{ ...field("Constructor"), key: "constructor" }] };
    await expect(saveItemType(admin(), COMPANY_ID, draft)).rejects.toThrow(/isn't allowed/);
    expect(await count("item_types where name = 'Press Run'")).toBe(0);
  });
});

it("won't delete a type that items were registered with, but deletes an unused one with its fields", async () => {
  await expect(deleteItemType(admin(), BIN_TYPE, "Bin")).rejects.toThrow("Can't delete Bin: items have already been registered with it.");

  const draft = pressDraft();
  await saveItemType(admin(), COMPANY_ID, draft);
  await deleteItemType(admin(), draft.id, "Press Run");
  expect(await loadItemType(admin(), draft.id)).toBeNull();
  expect(await count("field_definitions where item_type_id = $1", [draft.id])).toBe(0);
});

it("hides item types from anonymous visitors", async () => {
  expect(await loadItemType(pgliteRest(db, null) as never, BIN_TYPE)).toBeNull();
});
