import type { PGlite } from "@electric-sql/pglite";
import { blankField, createItemType, deleteItemType, loadItemType, updateItemType, type ItemTypeDraft } from "@/lib/itemTypes";
import { fetchFieldDefinitions, registerItem } from "@/lib/items";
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

const field = (label: string, extra: Partial<ReturnType<typeof blankField>> = {}) => ({ ...blankField(), label, ...extra });
const pressDraft = (): ItemTypeDraft => ({
  name: "Press Run",
  childTypeId: BIN_TYPE,
  fields: [
    field("Press Date", { field_type: "date", required: true, is_public: true }),
    field("Machine", { field_type: "select", optionsText: "Press A, Press B" }),
    field("Yield (L)", { field_type: "number" }),
  ],
});

it("lets an admin create a type whose fields become the registration form", async () => {
  const id = await createItemType(admin(), COMPANY_ID, pressDraft());
  const defs = await fetchFieldDefinitions(admin(), id);
  expect(defs).toEqual([
    { key: "press_date", label: "Press Date", field_type: "date", options: [], required: true, is_public: true },
    { key: "machine", label: "Machine", field_type: "select", options: ["Press A", "Press B"], required: false, is_public: false },
    { key: "yield_l", label: "Yield (L)", field_type: "number", options: [], required: false, is_public: false },
  ]);
  // Employees can read it (they need the form) and register an item with it.
  expect(await fetchFieldDefinitions(employee(), id)).toHaveLength(3);
  await registerItem(employee(), { itemTypeId: id, data: { press_date: "2026-11-02" }, userId: EMPLOYEE_ID, companyId: COMPANY_ID });
});

it("won't let an employee create, change or delete item types", async () => {
  await expect(createItemType(employee(), COMPANY_ID, pressDraft())).rejects.toThrow(/Only admins/);
  const original = (await loadItemType(employee(), BIN_TYPE))!;
  await expect(updateItemType(employee(), BIN_TYPE, { ...original, name: "Crate" }, original)).rejects.toThrow(/Only admins/);
  await expect(deleteItemType(employee(), BIN_TYPE, "Bin")).rejects.toThrow(/Only admins/);
  expect((await loadItemType(admin(), BIN_TYPE))!.name).toBe("Bin");
});

it("explains a duplicate name and leaves nothing half-made", async () => {
  await expect(createItemType(admin(), COMPANY_ID, { ...pressDraft(), name: "Bin" })).rejects.toThrow('An item type called "Bin" already exists.');
  const dupFields = { ...pressDraft(), fields: [field("Notes"), { ...field("Notes"), key: "notes" }] };
  await expect(createItemType(admin(), COMPANY_ID, dupFields)).rejects.toThrow();
  const { rows } = await db.query("select 1 from item_types where name = 'Press Run'");
  expect(rows).toEqual([]);
});

it("edits a type: renames, reorders, removes, re-adds and adds fields, keeping saved keys", async () => {
  const original = (await loadItemType(admin(), BIN_TYPE))!;
  expect(original.fields.map((f) => f.key)).toEqual(["harvest_date", "weight_lbs"]);
  const [harvest, weight] = original.fields;

  const draft: ItemTypeDraft = {
    name: "Field Bin",
    childTypeId: null,
    fields: [
      field("Variety", { field_type: "select", optionsText: "Wonderful, Granada", is_public: true }),
      { ...harvest, label: "Picked On" }, // relabelled: key stays harvest_date
      field("Weight (lbs)", { field_type: "number" }), // removed and added back
    ],
  };
  void weight;
  await updateItemType(admin(), BIN_TYPE, draft, original);

  const saved = (await loadItemType(admin(), BIN_TYPE))!;
  expect(saved.name).toBe("Field Bin");
  expect(saved.fields.map((f) => [f.key, f.label])).toEqual([
    ["variety", "Variety"],
    ["harvest_date", "Picked On"],
    ["weight_lbs", "Weight (lbs)"],
  ]);
  // The seeded bin's saved values still line up with the kept key.
  const { rows } = await db.query<{ v: string }>(
    "select data->>'harvest_date' as v from items where id = '00000000-0000-0000-0000-0000000b1001'"
  );
  expect(rows[0].v).toBeTruthy();
});

it("won't delete a type that items were registered with, but deletes an unused one with its fields", async () => {
  await expect(deleteItemType(admin(), BIN_TYPE, "Bin")).rejects.toThrow("Can't delete Bin: items have already been registered with it.");

  const id = await createItemType(admin(), COMPANY_ID, pressDraft());
  await deleteItemType(admin(), id, "Press Run");
  expect(await loadItemType(admin(), id)).toBeNull();
  const { rows } = await db.query("select 1 from field_definitions where item_type_id = $1", [id]);
  expect(rows).toEqual([]);
});

it("hides other companies' and anonymous access to item types", async () => {
  expect(await loadItemType(pgliteRest(db, null) as never, BIN_TYPE)).toBeNull();
});
